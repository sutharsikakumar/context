import { describe, expect, it } from 'vitest';

import { resolveEffectiveMetadata } from '../../src/services/annotations/effectiveMetadata.ts';
import {
  evaluateSmartCollections,
  findNewCollectionCandidates,
  scoreItemForCollection,
} from '../../src/services/collections/smartCollectionRules.ts';
import type { Collection } from '../../src/types/collection.ts';
import type { SavedItemAnnotation } from '../../src/types/annotation.ts';
import type { SavedItem } from '../../src/types/saved-item.ts';

function smartCollection(over: Partial<Collection>): Collection {
  return {
    id: over.id ?? 'sc1',
    userId: 'u1',
    name: over.name ?? 'NYC trip',
    type: 'smart',
    defaultView: 'map',
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
    ...over,
  };
}

function effectiveFor(annotation: Partial<SavedItemAnnotation>) {
  return resolveEffectiveMetadata(
    {
      id: 'a1', savedItemId: 'i1', revision: 1,
      createdAt: '2026-07-01T00:00:00Z', updatedAt: '2026-07-01T00:00:00Z',
      ...annotation,
    },
    [],
  );
}

const nycTrip = smartCollection({
  id: 'nyc', name: 'NYC trip', definition: { location: { city: 'New York' } },
});
const item: SavedItem = {
  id: 'i1', userId: 'u1', sourceType: 'url',
  originalUrl: 'https://example.com', savedAt: '2026-07-10T00:00:00Z',
};

describe('scoreItemForCollection', () => {
  it('full definition match yields confidence 1', () => {
    const effective = effectiveFor({ location: { city: 'New York' } });
    expect(scoreItemForCollection(nycTrip, effective).confidence).toBe(1);
  });

  it('no match yields 0 (no auto-add for unrelated items)', () => {
    const effective = effectiveFor({ location: { city: 'Durham' } });
    expect(scoreItemForCollection(nycTrip, effective).confidence).toBe(0);
  });

  it('partial match on multi-criteria definition scales down', () => {
    const both = smartCollection({
      id: 'food-nyc',
      definition: { primaryType: 'food', location: { city: 'New York' } },
    });
    const effective = effectiveFor({ location: { city: 'New York' }, primaryType: 'place' });
    const { confidence } = scoreItemForCollection(both, effective);
    expect(confidence).toBeGreaterThan(0);
    expect(confidence).toBeLessThan(0.8);
  });
});

describe('evaluateSmartCollections', () => {
  it('auto-adds only at high confidence', () => {
    const effective = effectiveFor({ location: { city: 'New York' } });
    const result = evaluateSmartCollections(item, effective, [nycTrip], [], new Set());
    expect(result.autoAdd).toHaveLength(1);
    expect(result.autoAdd[0].collectionId).toBe('nyc');
  });

  it('suggests (not adds) at medium confidence', () => {
    const both = smartCollection({
      id: 'food-nyc',
      definition: { primaryType: 'food', location: { city: 'New York' } },
    });
    const effective = effectiveFor({ location: { city: 'New York' }, primaryType: 'place' });
    const result = evaluateSmartCollections(item, effective, [both], [], new Set());
    expect(result.autoAdd).toHaveLength(0);
    expect(result.suggestions).toHaveLength(1);
  });

  it('never re-adds an excluded (manually removed) item', () => {
    const effective = effectiveFor({ location: { city: 'New York' } });
    const result = evaluateSmartCollections(
      item, effective, [nycTrip],
      [{ id: 'x1', collectionId: 'nyc', savedItemId: 'i1', createdAt: '2026-07-01T00:00:00Z' }],
      new Set(),
    );
    expect(result.autoAdd).toHaveLength(0);
    expect(result.suggestions).toHaveLength(0);
  });

  it('skips collections the item already belongs to', () => {
    const effective = effectiveFor({ location: { city: 'New York' } });
    const result = evaluateSmartCollections(item, effective, [nycTrip], [], new Set(['nyc']));
    expect(result.autoAdd).toHaveLength(0);
  });
});

describe('findNewCollectionCandidates', () => {
  const mk = (id: string, city: string, topic: string) => ({
    item: { ...item, id },
    effective: effectiveFor({ location: { city }, topics: [topic] }),
  });

  it('requires multiple items sharing multiple signals', () => {
    const two = [mk('i1', 'Raleigh', 'coffee'), mk('i2', 'Raleigh', 'coffee')];
    expect(findNewCollectionCandidates(two, [])).toHaveLength(0);

    const three = [...two, mk('i3', 'Raleigh', 'coffee')];
    const candidates = findNewCollectionCandidates(three, []);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].signals).toEqual(['shared city', 'repeated topic']);
  });

  it('does not duplicate an existing collection name', () => {
    const three = [mk('i1', 'Raleigh', 'coffee'), mk('i2', 'Raleigh', 'coffee'), mk('i3', 'Raleigh', 'coffee')];
    const existing = smartCollection({ id: 'e1', name: 'coffee in Raleigh' });
    expect(findNewCollectionCandidates(three, [existing])).toHaveLength(0);
  });
});
