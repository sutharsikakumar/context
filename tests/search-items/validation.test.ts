import { describe, expect, it } from 'vitest';

import { validateSearchInput } from '../../src/services/search/searchValidation.ts';

describe('validateSearchInput', () => {
  it('accepts a plain query', () => {
    expect(validateSearchInput({ query: 'ramen in durham' })).toBeNull();
  });

  it('accepts an empty query (filter-only search)', () => {
    expect(validateSearchInput({ query: '' })).toBeNull();
  });

  it('accepts structured location filters (map search)', () => {
    expect(
      validateSearchInput({
        query: 'restaurants',
        filters: { location: { latitude: 36.0, longitude: -78.9, radiusKm: 10 } },
      }),
    ).toBeNull();
  });

  it('rejects invalid coordinates and non-positive radii', () => {
    expect(
      validateSearchInput({
        query: 'x',
        filters: { location: { latitude: 120, longitude: 0, radiusKm: 5 } },
      }),
    ).not.toBeNull();
    expect(
      validateSearchInput({
        query: 'x',
        filters: { location: { latitude: 0, longitude: 0, radiusKm: 0 } },
      }),
    ).not.toBeNull();
  });

  it('rejects excessively long queries', () => {
    expect(validateSearchInput({ query: 'a'.repeat(501) })).not.toBeNull();
  });
});
