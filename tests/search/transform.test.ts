import { describe, it, expect } from 'vitest';
import {
  buildMemoryCard,
  assembleResults,
  deriveThumbnailPath,
  type MemoryRow,
  type HybridScoreRow,
} from '../../supabase/functions/search-memories/transform.ts';

function memoryRow(overrides: Partial<MemoryRow> = {}): MemoryRow {
  return {
    id: 'm1',
    status: 'ready',
    source_type: 'web_url',
    source_url: 'https://example.com/creamery',
    asset_path: 'user-1/m1/original.png',
    title: 'Bi-Rite Creamery',
    summary: 'Ice cream near Dolores Park.',
    content_type: 'food',
    extraction: {
      topics: [
        { label: 'ice cream', confidence: 0.9 },
        { label: 'dessert', confidence: 0.6 },
        { label: 'low', confidence: 0.1 },
      ],
      location: { name: 'Bi-Rite Creamery', city: 'San Francisco', latitude: 37.76, longitude: -122.43 },
    },
    needs_review: false,
    capture_context: {},
    client_created_at: '2026-07-10T00:00:00Z',
    created_at: '2026-07-09T00:00:00Z',
    ...overrides,
  };
}

describe('buildMemoryCard', () => {
  it('maps a full row into a MemoryCardDTO', () => {
    const card = buildMemoryCard(memoryRow());
    expect(card).toMatchObject({
      id: 'm1',
      status: 'ready',
      sourceType: 'web_url',
      sourceUrl: 'https://example.com/creamery',
      title: 'Bi-Rite Creamery',
      contentType: 'food',
    });
    expect(card.topics).toEqual(['ice cream', 'dessert', 'low']);
    expect(card.location).toEqual({
      name: 'Bi-Rite Creamery',
      city: 'San Francisco',
      latitude: 37.76,
      longitude: -122.43,
    });
    expect(card.capturedAt).toBe('2026-07-10T00:00:00Z');
    expect(card.thumbnailUrl).toBeUndefined();
  });

  it('parses extraction supplied as a JSON string', () => {
    const card = buildMemoryCard(memoryRow({ extraction: JSON.stringify({ topics: [{ label: 't', confidence: 1 }] }) }));
    expect(card.topics).toEqual(['t']);
  });

  it('falls back to created_at, coerces unknown enums, and handles missing fields', () => {
    const card = buildMemoryCard(
      memoryRow({
        content_type: 'weird',
        source_type: 'nonsense',
        status: 'bogus',
        title: '   ',
        summary: null,
        source_url: null,
        extraction: null,
        client_created_at: null,
      }),
    );
    expect(card.contentType).toBe('other');
    expect(card.sourceType).toBe('unknown');
    expect(card.title).toBe('(untitled)');
    expect(card.summary).toBe('');
    expect(card.sourceUrl).toBeUndefined();
    expect(card.topics).toEqual([]);
    expect(card.location).toBeUndefined();
    expect(card.capturedAt).toBe('2026-07-09T00:00:00Z');
  });
});

describe('assembleResults', () => {
  const scoreRows: HybridScoreRow[] = [
    { memory_id: 'm2', score: 0.9, vector_similarity: 0.8, fulltext_rank: 0.7, recency_score: 0.9 },
    { memory_id: 'm1', score: 0.5, vector_similarity: 0.3, fulltext_rank: 0.9, recency_score: 0.2 },
    { memory_id: 'missing', score: 0.4, vector_similarity: 0.2, fulltext_rank: 0.2, recency_score: 0.2 },
  ];
  const memoryRows = [memoryRow({ id: 'm1' }), memoryRow({ id: 'm2', title: 'Second' })];

  it('preserves RPC score order and drops rows not loaded (RLS)', () => {
    const results = assembleResults({ scoreRows, memoryRows, query: 'ice cream' });
    expect(results.map((r) => r.id)).toEqual(['m2', 'm1']);
    expect(results[0].score).toBe(0.9);
    expect(results[0].matchReasons.length).toBeGreaterThan(0);
  });

  it('coerces numeric strings from PostgREST', () => {
    const results = assembleResults({
      scoreRows: [{ memory_id: 'm1', score: '0.42', vector_similarity: '0.5', fulltext_rank: '0.5', recency_score: '0.5' }],
      memoryRows: [memoryRow({ id: 'm1' })],
      query: 'q',
    });
    expect(results[0].score).toBeCloseTo(0.42);
  });

  it('attaches thumbnail URLs only when supplied', () => {
    const results = assembleResults({
      scoreRows,
      memoryRows,
      query: 'ice cream',
      thumbnailUrlByMemoryId: { m2: 'https://signed/thumb.png' },
    });
    expect(results.find((r) => r.id === 'm2')?.thumbnailUrl).toBe('https://signed/thumb.png');
    expect(results.find((r) => r.id === 'm1')?.thumbnailUrl).toBeUndefined();
  });
});

describe('deriveThumbnailPath', () => {
  it('uses the original asset extension when present', () => {
    expect(deriveThumbnailPath('user-1', 'm1', 'user-1/m1/original.png')).toBe('user-1/m1/thumbnail.png');
  });
  it('defaults to jpg when no asset path', () => {
    expect(deriveThumbnailPath('user-1', 'm1', null)).toBe('user-1/m1/thumbnail.jpg');
  });
});
