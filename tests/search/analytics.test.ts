import { describe, it, expect, vi } from 'vitest';
import {
  buildSearchAnalyticsPayload,
  recordSearchAnalytics,
  ANALYTICS_QUERY_MAX_CHARS,
} from '../../supabase/functions/search-memories/analytics.ts';
import type { NormalizedSearchRequest } from '../../supabase/functions/search-memories/validation.ts';

function request(overrides: Partial<NormalizedSearchRequest> = {}): NormalizedSearchRequest {
  return {
    query: 'ice cream near dolores park',
    limit: 20,
    filters: {
      contentTypes: null,
      sourceTypes: null,
      createdAfter: null,
      createdBefore: null,
      latitude: null,
      longitude: null,
      radiusKm: null,
    },
    ...overrides,
  };
}

describe('buildSearchAnalyticsPayload', () => {
  it('summarizes results and filter usage without leaking raw filter values', () => {
    const payload = buildSearchAnalyticsPayload({
      request: request({
        filters: {
          contentTypes: ['food'],
          sourceTypes: null,
          createdAfter: '2026-07-01T00:00:00Z',
          createdBefore: null,
          latitude: 1,
          longitude: 2,
          radiusKm: 3,
        },
      }),
      resultCount: 4,
      topScore: 0.87654,
      embeddingModel: 'fake-embedding',
      embeddingFake: true,
    });
    expect(payload.resultCount).toBe(4);
    expect(payload.topScore).toBeCloseTo(0.8765);
    expect(payload.filtersUsed).toEqual({
      contentTypes: true,
      sourceTypes: false,
      createdAfter: true,
      createdBefore: false,
      geo: true,
    });
    // Raw geo/date values must not appear anywhere in the payload.
    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('2026-07-01');
    expect(serialized).not.toContain('"latitude"');
    expect(payload.embeddingFake).toBe(true);
  });

  it('truncates long queries and records the true length', () => {
    const long = 'a'.repeat(ANALYTICS_QUERY_MAX_CHARS + 50);
    const payload = buildSearchAnalyticsPayload({
      request: request({ query: long }),
      resultCount: 0,
      topScore: null,
      embeddingModel: 'm',
      embeddingFake: true,
    });
    expect(payload.query).toHaveLength(ANALYTICS_QUERY_MAX_CHARS);
    expect(payload.queryTruncated).toBe(true);
    expect(payload.queryLength).toBe(long.length);
    expect(payload.topScore).toBeNull();
  });
});

describe('recordSearchAnalytics', () => {
  it('inserts a memory_search_submitted feedback event scoped to the user', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const client = { from: vi.fn().mockReturnValue({ insert }) };
    const payload = buildSearchAnalyticsPayload({
      request: request(),
      resultCount: 2,
      topScore: 0.5,
      embeddingModel: 'fake-embedding',
      embeddingFake: true,
    });
    const res = await recordSearchAnalytics(client, 'user-1', payload);
    expect(res.ok).toBe(true);
    expect(client.from).toHaveBeenCalledWith('feedback_events');
    expect(insert).toHaveBeenCalledWith({
      user_id: 'user-1',
      event_type: 'memory_search_submitted',
      payload,
    });
  });

  it('never throws when the insert fails', async () => {
    const client = { from: () => ({ insert: async () => ({ error: { message: 'boom' } }) }) };
    const payload = buildSearchAnalyticsPayload({
      request: request(),
      resultCount: 0,
      topScore: null,
      embeddingModel: 'm',
      embeddingFake: true,
    });
    const res = await recordSearchAnalytics(client, 'user-1', payload);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('boom');
  });
});
