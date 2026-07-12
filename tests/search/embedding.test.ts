import { describe, it, expect } from 'vitest';
import {
  fakeEmbedding,
  toPgVectorLiteral,
  getQueryEmbedding,
} from '../../supabase/functions/search-memories/embedding.ts';

describe('fakeEmbedding', () => {
  it('is deterministic for the same text', () => {
    const a = fakeEmbedding('blue dress');
    const b = fakeEmbedding('blue dress');
    expect(a).toEqual(b);
  });

  it('produces a 768-dim unit vector by default', () => {
    const v = fakeEmbedding('anything');
    expect(v).toHaveLength(768);
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it('is case- and whitespace-insensitive but differs across meanings', () => {
    expect(fakeEmbedding('Cafe')).toEqual(fakeEmbedding('  cafe '));
    expect(fakeEmbedding('cafe')).not.toEqual(fakeEmbedding('event'));
  });

  it('honors a custom dimensionality', () => {
    expect(fakeEmbedding('x', 16)).toHaveLength(16);
  });
});

describe('toPgVectorLiteral', () => {
  it('formats as a bracketed comma list', () => {
    expect(toPgVectorLiteral([0.1, -0.2, 0.3])).toBe('[0.1,-0.2,0.3]');
  });
});

describe('getQueryEmbedding', () => {
  it('uses the fake provider when provider is not gemini', async () => {
    const r = await getQueryEmbedding('hello', { provider: 'fake', model: 'm', dimensions: 768 });
    expect(r.fake).toBe(true);
    expect(r.dimensions).toBe(768);
    expect(r.vector).toHaveLength(768);
  });

  it('falls back to fake when gemini is selected but no api key is present', async () => {
    const r = await getQueryEmbedding('hello', { provider: 'gemini', model: 'm', dimensions: 768 });
    expect(r.fake).toBe(true);
  });

  it('calls the provider when configured with an api key', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (url: string) => {
      calls.push(String(url));
      return {
        ok: true,
        json: async () => ({ embedding: { values: [0.1, 0.2, 0.3] } }),
      } as unknown as Response;
    }) as unknown as typeof fetch;

    const r = await getQueryEmbedding(
      'hello',
      { provider: 'gemini', model: 'gemini-embedding-001', dimensions: 3, apiKey: 'secret' },
      fakeFetch,
    );
    expect(r.fake).toBe(false);
    expect(r.vector).toEqual([0.1, 0.2, 0.3]);
    expect(calls[0]).toContain('gemini-embedding-001');
  });

  it('throws when the provider returns no vector', async () => {
    const fakeFetch = (async () => ({ ok: true, json: async () => ({}) }) as unknown as Response) as unknown as typeof fetch;
    await expect(
      getQueryEmbedding('hi', { provider: 'gemini', model: 'm', dimensions: 3, apiKey: 'k' }, fakeFetch),
    ).rejects.toThrow();
  });
});
