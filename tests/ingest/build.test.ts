import { describe, it, expect } from 'vitest';
import {
  resolveSource,
  buildMemoryInsertRow,
  buildProcessingMessage,
} from '../../supabase/functions/ingest-memory/build.ts';
import { ApiErrorException } from '../../supabase/functions/_shared/http/errors.ts';
import type { CreateMemoryRequest } from '../../supabase/functions/_shared/contracts/index.ts';

describe('resolveSource', () => {
  it('detects + canonicalizes a youtube url regardless of client sourceType', () => {
    const r = resolveSource({
      sourceType: 'web_url',
      sourceChannel: 'browser_extension',
      idempotencyKey: 'k',
      sourceUrl: 'https://youtu.be/abcdEFGH123?si=track',
    });
    expect(r.sourceType).toBe('youtube');
    expect(r.canonicalUrl).toBe('https://www.youtube.com/watch?v=abcdEFGH123');
  });

  it('keeps client sourceType when there is no url', () => {
    const r = resolveSource({
      sourceType: 'screenshot',
      sourceChannel: 'app_upload',
      idempotencyKey: 'k',
      assetPath: 'u/m/original.png',
    });
    expect(r.sourceType).toBe('screenshot');
    expect(r.canonicalUrl).toBeNull();
  });

  it('rejects a non-http(s) url with UNSUPPORTED_SOURCE', () => {
    try {
      resolveSource({
        sourceType: 'web_url',
        sourceChannel: 'browser_extension',
        idempotencyKey: 'k',
        sourceUrl: 'ftp://example.com/x',
      });
    } catch (e) {
      expect((e as ApiErrorException).code).toBe('UNSUPPORTED_SOURCE');
      return;
    }
    throw new Error('expected throw');
  });
});

describe('buildMemoryInsertRow', () => {
  const request: CreateMemoryRequest = {
    sourceType: 'web_url',
    sourceChannel: 'browser_extension',
    idempotencyKey: 'idem-1',
    sourceUrl: 'https://example.com/a?utm_source=x',
  };

  it('produces a snake_case row with status queued and derived fields', () => {
    const resolved = resolveSource(request);
    const row = buildMemoryInsertRow({ request, userId: 'user-1', memoryId: 'mem-1', resolved });
    expect(row).toMatchObject({
      id: 'mem-1',
      user_id: 'user-1',
      source_type: 'web_url',
      source_channel: 'browser_extension',
      source_url: 'https://example.com/a?utm_source=x',
      canonical_url: 'https://example.com/a',
      idempotency_key: 'idem-1',
      status: 'queued',
    });
    expect(row.content_hash).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(row.capture_context).toEqual({});
  });

  it('nulls out absent optional fields', () => {
    const req: CreateMemoryRequest = {
      sourceType: 'text',
      sourceChannel: 'manual_entry',
      idempotencyKey: 'k',
      rawText: 'hi',
    };
    const row = buildMemoryInsertRow({
      request: req,
      userId: 'u',
      memoryId: 'm',
      resolved: resolveSource(req),
    });
    expect(row.source_url).toBeNull();
    expect(row.asset_path).toBeNull();
    expect(row.canonical_url).toBeNull();
    expect(row.raw_text).toBe('hi');
  });
});

describe('buildProcessingMessage', () => {
  it('builds the locked queue message shape', () => {
    const msg = buildProcessingMessage('mem-1', 'user-1', 1, new Date('2026-07-11T00:00:00.000Z'));
    expect(msg).toEqual({
      schemaVersion: '1.0',
      memoryId: 'mem-1',
      userId: 'user-1',
      attempt: 1,
      enqueuedAt: '2026-07-11T00:00:00.000Z',
    });
  });
});
