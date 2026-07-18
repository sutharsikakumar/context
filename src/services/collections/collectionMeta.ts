/**
 * Pure display helpers for collections (system-generated row descriptions).
 */

import type { Collection } from '@/types/collection';

/**
 * System-generated lightweight description, e.g.
 *   "no filter · all saved items"
 *   "type: event · card view"
 *   "location: New York · map view"
 *   "manual collection · 8 items"
 */
export function describeCollection(collection: Collection, itemCount?: number): string {
  const view = collection.defaultView === 'map' ? 'map view' : 'card view';

  if (collection.systemKey === 'view_all') return 'no filter · all saved items';
  if (collection.systemKey === 'unsorted') return 'items without a clear collection';

  if (collection.definition?.primaryType) {
    return `type: ${collection.definition.primaryType} · ${view}`;
  }
  const city = collection.definition?.location?.city;
  if (city) {
    return `location: ${city} · ${view}`;
  }
  if (collection.definition?.topics?.length) {
    return `topic: ${collection.definition.topics[0]} · ${view}`;
  }
  if (collection.type === 'manual') {
    return itemCount !== undefined
      ? `manual collection · ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`
      : 'manual collection';
  }
  return collection.description ?? view;
}

/** Sort: View all first, then pinned, then favorites, then by creation. */
export function sortCollectionsForDisplay(collections: readonly Collection[]): Collection[] {
  return [...collections].sort((a, b) => {
    const aAll = a.systemKey === 'view_all' ? 0 : 1;
    const bAll = b.systemKey === 'view_all' ? 0 : 1;
    if (aAll !== bAll) return aAll - bAll;
    const aPin = a.isPinned ? 0 : 1;
    const bPin = b.isPinned ? 0 : 1;
    if (aPin !== bPin) return aPin - bPin;
    const aFav = a.isFavorite ? 0 : 1;
    const bFav = b.isFavorite ? 0 : 1;
    if (aFav !== bFav) return aFav - bFav;
    return a.createdAt < b.createdAt ? -1 : 1;
  });
}
