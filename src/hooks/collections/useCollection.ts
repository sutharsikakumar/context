/**
 * One collection plus its resolved items (originals, in save order) and their
 * effective metadata. Items resolve through membership rules — View all always
 * contains everything.
 */

import { useMemo } from 'react';

import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import { useLibrary } from '@/hooks/library/library-context';
import {
  resolveCollectionItemIds,
  type MembershipContext,
} from '@/services/collections/membershipResolution';
import type { Collection } from '@/types/collection';
import type { SavedItem } from '@/types/saved-item';

export interface CollectionResult {
  collection: Collection | undefined;
  items: SavedItem[];
  effectiveById: Map<string, EffectiveMetadata>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useCollection(collectionId: string | undefined): CollectionResult {
  const library = useLibrary();

  const collection = useMemo(
    () => library.collections.find((c) => c.id === collectionId),
    [library.collections, collectionId],
  );

  const items = useMemo(() => {
    if (!collection) return [];
    const context: MembershipContext = {
      items: library.items,
      effectiveById: library.effectiveById,
      memberships: library.memberships,
      exclusions: library.exclusions,
      collections: library.collections,
    };
    const ids = resolveCollectionItemIds(collection, context);
    const byId = new Map(library.items.map((i) => [i.id, i]));
    const resolved: SavedItem[] = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (item) resolved.push(item);
    }
    return resolved;
  }, [collection, library.items, library.effectiveById, library.memberships, library.exclusions, library.collections]);

  return {
    collection,
    items,
    effectiveById: library.effectiveById,
    loading: library.loading,
    error: library.error,
    refresh: library.refresh,
  };
}
