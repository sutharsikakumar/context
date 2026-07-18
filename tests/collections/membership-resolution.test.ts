import { describe, expect, it } from 'vitest';

import { resolveEffectiveMetadata } from '../../src/services/annotations/effectiveMetadata.ts';
import {
  computeCollectionCounts,
  resolveCollectionItemIds,
  type MembershipContext,
} from '../../src/services/collections/membershipResolution.ts';
import type {
  Collection,
  CollectionExclusion,
  CollectionMembership,
} from '../../src/types/collection.ts';
import type { SavedItemAnnotation, SavedItemPrimaryType } from '../../src/types/annotation.ts';
import type { SavedItem } from '../../src/types/saved-item.ts';

let seq = 0;
function item(id: string, savedAt: string): SavedItem {
  return { id, userId: 'u1', sourceType: 'text', originalSharedText: id, savedAt };
}

function collection(over: Partial<Collection>): Collection {
  seq += 1;
  return {
    id: over.id ?? `c${seq}`,
    userId: 'u1',
    name: over.name ?? 'Collection',
    type: over.type ?? 'manual',
    defaultView: 'cards',
    createdAt: '2026-07-01T00:00:00Z',
    updatedAt: '2026-07-01T00:00:00Z',
    ...over,
  };
}

function membership(
  collectionId: string,
  savedItemId: string,
  source: CollectionMembership['source'] = 'manual',
): CollectionMembership {
  seq += 1;
  return { id: `m${seq}`, collectionId, savedItemId, source, createdAt: '2026-07-01T00:00:00Z' };
}

function exclusion(collectionId: string, savedItemId: string): CollectionExclusion {
  seq += 1;
  return { id: `x${seq}`, collectionId, savedItemId, createdAt: '2026-07-01T00:00:00Z' };
}

function effectiveMap(types: Record<string, SavedItemPrimaryType | undefined>) {
  const map = new Map<string, ReturnType<typeof resolveEffectiveMetadata>>();
  for (const [id, primaryType] of Object.entries(types)) {
    const annotation: SavedItemAnnotation | undefined = primaryType
      ? {
          id: `a-${id}`, savedItemId: id, revision: 1, primaryType,
          createdAt: '2026-07-01T00:00:00Z', updatedAt: '2026-07-01T00:00:00Z',
        }
      : undefined;
    map.set(id, resolveEffectiveMetadata(annotation, []));
  }
  return map;
}

const viewAll = collection({ id: 'view-all', type: 'system', systemKey: 'view_all', name: 'View all' });
const events = collection({
  id: 'events', type: 'system', systemKey: 'events', name: 'Events',
  definition: { primaryType: 'event' },
});
const unsorted = collection({ id: 'unsorted', type: 'system', systemKey: 'unsorted', name: 'Unsorted' });
const trip = collection({ id: 'trip', type: 'smart', name: 'NYC trip' });

const items = [item('i1', '2026-07-01T00:00:00Z'), item('i2', '2026-07-02T00:00:00Z'), item('i3', '2026-07-03T00:00:00Z')];

function context(over: Partial<MembershipContext> = {}): MembershipContext {
  return {
    items,
    effectiveById: effectiveMap({ i1: 'event', i2: 'food', i3: undefined }),
    memberships: [],
    exclusions: [],
    collections: [viewAll, events, unsorted, trip],
    ...over,
  };
}

describe('resolveCollectionItemIds', () => {
  it('View all always contains every saved item, even unannotated ones', () => {
    expect(resolveCollectionItemIds(viewAll, context())).toEqual(['i3', 'i2', 'i1']);
  });

  it('View all ignores exclusions — nothing hides an item from View all', () => {
    const ctx = context({ exclusions: [exclusion('view-all', 'i1')] });
    expect(resolveCollectionItemIds(viewAll, ctx)).toContain('i1');
  });

  it('typed system collections match by effective type', () => {
    expect(resolveCollectionItemIds(events, context())).toEqual(['i1']);
  });

  it('one item can belong to multiple collections', () => {
    const ctx = context({ memberships: [membership('trip', 'i1')] });
    expect(resolveCollectionItemIds(events, ctx)).toContain('i1');
    expect(resolveCollectionItemIds(trip, ctx)).toContain('i1');
    expect(resolveCollectionItemIds(viewAll, ctx)).toContain('i1');
  });

  it('manual membership overrides smart/type logic (adds regardless of type)', () => {
    const ctx = context({ memberships: [membership('events', 'i2', 'manual')] });
    expect(resolveCollectionItemIds(events, ctx)).toEqual(['i2', 'i1']);
  });

  it('manual removal (exclusion) is not reversed by type-based assignment', () => {
    const ctx = context({ exclusions: [exclusion('events', 'i1')] });
    expect(resolveCollectionItemIds(events, ctx)).toEqual([]);
  });

  it('unannotated items land in Unsorted, never hidden', () => {
    expect(resolveCollectionItemIds(unsorted, context())).toEqual(['i3']);
  });

  it('manually placed items leave Unsorted', () => {
    const ctx = context({ memberships: [membership('trip', 'i3', 'manual')] });
    expect(resolveCollectionItemIds(unsorted, ctx)).toEqual([]);
  });

  it('smart/manual collections resolve membership rows minus exclusions', () => {
    const ctx = context({
      memberships: [membership('trip', 'i1', 'smart_rule'), membership('trip', 'i2')],
      exclusions: [exclusion('trip', 'i1')],
    });
    expect(resolveCollectionItemIds(trip, ctx)).toEqual(['i2']);
  });

  it('deleting a collection leaves items intact (items are independent rows)', () => {
    const withoutTrip = context({
      memberships: [membership('trip', 'i2')],
      collections: [viewAll, events, unsorted],
    });
    // The collection is gone; every item still exists in View all.
    expect(resolveCollectionItemIds(viewAll, withoutTrip)).toHaveLength(3);
  });
});

describe('computeCollectionCounts', () => {
  it('computes per-collection counts', () => {
    const counts = computeCollectionCounts([viewAll, events, unsorted], context());
    expect(counts.get('view-all')).toBe(3);
    expect(counts.get('events')).toBe(1);
    expect(counts.get('unsorted')).toBe(1);
  });
});
