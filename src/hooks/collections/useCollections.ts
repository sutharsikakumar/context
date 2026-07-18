/**
 * Collections list with computed item counts, sorted for display
 * (View all first, then pinned/favorites).
 */

import { useMemo } from 'react';

import { useLibrary } from '@/hooks/library/library-context';
import { sortCollectionsForDisplay } from '@/services/collections/collectionMeta';
import {
  computeCollectionCounts,
  type MembershipContext,
} from '@/services/collections/membershipResolution';
import type { Collection } from '@/types/collection';

export interface CollectionsResult {
  collections: Collection[];
  counts: Map<string, number>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useCollections(): CollectionsResult {
  const library = useLibrary();

  const context = useMemo<MembershipContext>(
    () => ({
      items: library.items,
      effectiveById: library.effectiveById,
      memberships: library.memberships,
      exclusions: library.exclusions,
      collections: library.collections,
    }),
    [library.items, library.effectiveById, library.memberships, library.exclusions, library.collections],
  );

  const collections = useMemo(
    () => sortCollectionsForDisplay(library.collections),
    [library.collections],
  );

  const counts = useMemo(
    () => computeCollectionCounts(library.collections, context),
    [library.collections, context],
  );

  return {
    collections,
    counts,
    loading: library.loading,
    error: library.error,
    refresh: library.refresh,
  };
}
