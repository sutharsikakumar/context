import { describe, expect, it } from 'vitest';

import {
  describeCollection,
  sortCollectionsForDisplay,
} from '../../src/services/collections/collectionMeta.ts';
import type { Collection } from '../../src/types/collection.ts';

function collection(over: Partial<Collection>): Collection {
  return {
    id: over.id ?? 'c1',
    userId: 'u1',
    name: over.name ?? 'Collection',
    type: over.type ?? 'manual',
    defaultView: over.defaultView ?? 'cards',
    createdAt: over.createdAt ?? '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
    ...over,
  };
}

describe('describeCollection', () => {
  it('View all → no filter · all saved items', () => {
    expect(describeCollection(collection({ systemKey: 'view_all', type: 'system' }))).toBe(
      'no filter · all saved items',
    );
  });

  it('typed system collection → type + view', () => {
    expect(
      describeCollection(
        collection({ systemKey: 'events', type: 'system', definition: { primaryType: 'event' } }),
      ),
    ).toBe('type: event · card view');
  });

  it('location-based smart collection → location + view', () => {
    expect(
      describeCollection(
        collection({ type: 'smart', defaultView: 'map', definition: { location: { city: 'New York' } } }),
      ),
    ).toBe('location: New York · map view');
  });

  it('manual collection → item count', () => {
    expect(describeCollection(collection({}), 8)).toBe('manual collection · 8 items');
    expect(describeCollection(collection({}), 1)).toBe('manual collection · 1 item');
  });
});

describe('sortCollectionsForDisplay', () => {
  it('puts View all first, then pinned, then favorites', () => {
    const sorted = sortCollectionsForDisplay([
      collection({ id: 'fav', isFavorite: true, createdAt: '2026-07-03T00:00:00Z' }),
      collection({ id: 'plain', createdAt: '2026-07-02T00:00:00Z' }),
      collection({ id: 'pin', isPinned: true, createdAt: '2026-07-04T00:00:00Z' }),
      collection({ id: 'all', systemKey: 'view_all', type: 'system', createdAt: '2026-07-05T00:00:00Z' }),
    ]);
    expect(sorted.map((c) => c.id)).toEqual(['all', 'pin', 'fav', 'plain']);
  });
});
