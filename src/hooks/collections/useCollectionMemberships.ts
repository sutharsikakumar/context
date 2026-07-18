/**
 * Memberships for one saved item + add/remove actions. Removal records an
 * exclusion (smart rules can't instantly re-add); neither action ever deletes
 * the item itself.
 */

import { useCallback, useMemo, useState } from 'react';

import { useLibrary } from '@/hooks/library/library-context';
import {
  addToCollection,
  removeFromCollection,
} from '@/services/collections/collectionMembershipService';
import type { Collection, CollectionMembership } from '@/types/collection';

export interface ItemMembershipsResult {
  memberships: CollectionMembership[];
  /** Collections the item currently belongs to. */
  collections: Collection[];
  add: (collectionId: string) => Promise<void>;
  remove: (collectionId: string) => Promise<void>;
  pending: boolean;
  error: string | null;
}

export function useCollectionMemberships(savedItemId: string | undefined): ItemMembershipsResult {
  const library = useLibrary();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const memberships = useMemo(
    () => library.memberships.filter((m) => m.savedItemId === savedItemId),
    [library.memberships, savedItemId],
  );

  const collections = useMemo(() => {
    const ids = new Set(memberships.map((m) => m.collectionId));
    return library.collections.filter((c) => ids.has(c.id));
  }, [memberships, library.collections]);

  const run = useCallback(
    async (action: () => Promise<void>) => {
      setPending(true);
      setError(null);
      try {
        await action();
        await library.refreshMetadata();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setPending(false);
      }
    },
    [library],
  );

  const add = useCallback(
    async (collectionId: string) => {
      if (!savedItemId) return;
      await run(() => addToCollection(collectionId, savedItemId));
    },
    [run, savedItemId],
  );

  const remove = useCallback(
    async (collectionId: string) => {
      if (!savedItemId) return;
      await run(() => removeFromCollection(collectionId, savedItemId));
    },
    [run, savedItemId],
  );

  return { memberships, collections, add, remove, pending, error };
}
