import { describe, expect, it } from 'vitest';

import {
  hasValidCoordinates,
  isNewerAnnotation,
  resolveEffectiveMetadata,
} from '../../src/services/annotations/effectiveMetadata.ts';
import type { SavedItemAnnotation } from '../../src/types/annotation.ts';
import type { UserCorrection } from '../../src/types/correction.ts';

function annotation(over: Partial<SavedItemAnnotation> = {}): SavedItemAnnotation {
  return {
    id: 'a1',
    savedItemId: 'item1',
    revision: 1,
    primaryType: 'food',
    location: { city: 'Durham', latitude: 36.0, longitude: -78.9 },
    eventTime: { start: '2026-08-01T18:00:00Z' },
    topics: ['ramen'],
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
    ...over,
  };
}

function correction(over: Partial<UserCorrection> = {}): UserCorrection {
  return {
    id: 'c1',
    savedItemId: 'item1',
    correctionType: 'type',
    correctedValue: { primaryType: 'event' },
    createdAt: '2026-07-02T00:00:00Z',
    ...over,
  };
}

describe('resolveEffectiveMetadata', () => {
  it('uses the annotation when no corrections exist', () => {
    const effective = resolveEffectiveMetadata(annotation(), []);
    expect(effective.primaryType).toBe('food');
    expect(effective.location?.city).toBe('Durham');
    expect(effective.corrected.primaryType).toBe(false);
  });

  it('user correction overrides the model annotation', () => {
    const effective = resolveEffectiveMetadata(annotation(), [correction()]);
    expect(effective.primaryType).toBe('event');
    expect(effective.corrected.primaryType).toBe(true);
  });

  it('a later annotation update does not overwrite a correction', () => {
    // Same corrections applied over a NEWER annotation (higher revision):
    // the correction still wins regardless of annotation recency.
    const newer = annotation({ revision: 7, primaryType: 'place' });
    const effective = resolveEffectiveMetadata(newer, [correction()]);
    expect(effective.primaryType).toBe('event');
  });

  it('latest correction of a given type wins', () => {
    const effective = resolveEffectiveMetadata(annotation(), [
      correction({ id: 'c1', correctedValue: { primaryType: 'event' }, createdAt: '2026-07-02T00:00:00Z' }),
      correction({ id: 'c2', correctedValue: { primaryType: 'reading' }, createdAt: '2026-07-03T00:00:00Z' }),
    ]);
    expect(effective.primaryType).toBe('reading');
  });

  it('corrected location updates map-relevant metadata', () => {
    const effective = resolveEffectiveMetadata(annotation(), [
      correction({
        correctionType: 'location',
        correctedValue: { city: 'Raleigh', latitude: 35.78, longitude: -78.64 },
      }),
    ]);
    expect(effective.location?.city).toBe('Raleigh');
    expect(effective.location?.latitude).toBe(35.78);
    expect(effective.corrected.location).toBe(true);
  });

  it('handles a missing annotation entirely — item stays usable', () => {
    const effective = resolveEffectiveMetadata(undefined, []);
    expect(effective.primaryType).toBeUndefined();
    expect(effective.topics).toEqual([]);
  });

  it('ignores malformed correction values', () => {
    const effective = resolveEffectiveMetadata(annotation(), [
      correction({ correctedValue: { primaryType: 'not-a-type' } }),
    ]);
    expect(effective.primaryType).toBe('food');
  });
});

describe('isNewerAnnotation (stale-response guard)', () => {
  it('accepts the first annotation', () => {
    expect(isNewerAnnotation(undefined, annotation())).toBe(true);
  });

  it('accepts strictly newer revisions and rejects stale ones', () => {
    const current = annotation({ revision: 3 });
    expect(isNewerAnnotation(current, annotation({ revision: 4 }))).toBe(true);
    expect(isNewerAnnotation(current, annotation({ revision: 3 }))).toBe(false);
    expect(isNewerAnnotation(current, annotation({ revision: 2 }))).toBe(false);
  });
});

describe('hasValidCoordinates', () => {
  it('accepts valid in-range coordinates', () => {
    expect(hasValidCoordinates({ latitude: 36, longitude: -78.9 })).toBe(true);
  });

  it('rejects missing, non-finite, or out-of-range coordinates', () => {
    expect(hasValidCoordinates(undefined)).toBe(false);
    expect(hasValidCoordinates({ city: 'Durham' })).toBe(false);
    expect(hasValidCoordinates({ latitude: NaN, longitude: 0 })).toBe(false);
    expect(hasValidCoordinates({ latitude: 91, longitude: 0 })).toBe(false);
    expect(hasValidCoordinates({ latitude: 0, longitude: 181 })).toBe(false);
  });
});
