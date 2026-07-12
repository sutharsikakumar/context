import { describe, it, expect } from 'vitest';
import {
  buildMatchReasons,
  tokenizeQuery,
  type ComponentScores,
} from '../../supabase/functions/search-memories/match-reasons.ts';
import type { MemoryCardDTO } from '../../supabase/functions/_shared/contracts/index.ts';

function card(overrides: Partial<MemoryCardDTO> = {}): MemoryCardDTO {
  return {
    id: 'm1',
    status: 'ready',
    sourceType: 'web_url',
    title: 'Bi-Rite Creamery',
    summary: 'Popular ice cream shop near Dolores Park in San Francisco.',
    contentType: 'food',
    topics: ['ice cream', 'dessert'],
    location: { name: 'Bi-Rite Creamery', city: 'San Francisco', latitude: 37.76, longitude: -122.43 },
    capturedAt: '2026-07-10T00:00:00Z',
    needsReview: false,
    ...overrides,
  };
}

const lowScores: ComponentScores = { vectorSimilarity: 0.1, fulltextRank: 0.1, recencyScore: 0.1 };

describe('tokenizeQuery', () => {
  it('drops stopwords and short tokens, de-duplicates', () => {
    expect(tokenizeQuery('the ice cream place near Dolores Park')).toEqual([
      'ice', 'cream', 'place', 'dolores', 'park',
    ]);
    expect(tokenizeQuery('a a the of')).toEqual([]);
  });
});

describe('buildMatchReasons', () => {
  it('reports lexical overlap with quoted terms', () => {
    const reasons = buildMatchReasons('ice cream place near Dolores Park', card(), lowScores);
    expect(reasons.some((r) => r.startsWith('Mentions'))).toBe(true);
    expect(reasons[0]).toContain('"ice"');
  });

  it('adds a location reason when the query names the place/city', () => {
    const reasons = buildMatchReasons('ice cream near Dolores Park San Francisco', card(), lowScores);
    expect(reasons.some((r) => r.includes('San Francisco'))).toBe(true);
  });

  it('describes semantic similarity from the vector component', () => {
    const strong = buildMatchReasons('calm apartment vibes', card({ topics: [], summary: 'a home' }), {
      vectorSimilarity: 0.9,
      fulltextRank: 0,
      recencyScore: 0,
    });
    expect(strong).toContain('Strong match in meaning');

    const mid = buildMatchReasons('calm apartment vibes', card({ topics: [], summary: 'a home' }), {
      vectorSimilarity: 0.6,
      fulltextRank: 0,
      recencyScore: 0,
    });
    expect(mid).toContain('Similar in meaning');
  });

  it('references the content type when the query mentions it', () => {
    const reasons = buildMatchReasons('AI events in July', card({ contentType: 'event', topics: ['ai'] }), lowScores);
    expect(reasons.some((r) => r.includes('event'))).toBe(true);
  });

  it('flags recent saves', () => {
    const reasons = buildMatchReasons('something', card({ title: 'x', summary: '', topics: [], location: undefined }), {
      vectorSimilarity: 0,
      fulltextRank: 0,
      recencyScore: 0.95,
    });
    expect(reasons).toContain('Saved recently');
  });

  it('always returns at least one reason and caps at four', () => {
    const none = buildMatchReasons('zzz', card({ title: 'x', summary: '', topics: [], location: undefined }), lowScores);
    expect(none).toEqual(['Related to your search']);

    const many = buildMatchReasons('ice cream dessert food San Francisco', card(), {
      vectorSimilarity: 0.95,
      fulltextRank: 0.95,
      recencyScore: 0.95,
    });
    expect(many.length).toBeLessThanOrEqual(4);
  });
});
