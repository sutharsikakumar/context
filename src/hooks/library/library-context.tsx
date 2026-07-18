/**
 * LibraryProvider — the single client-side store for the saved-item library.
 * Loads originals + metadata, keeps them fresh via realtime, and exposes
 * optimistic mutations. Components never query Supabase directly; they use
 * the named hooks in `src/hooks/**` which read this context.
 *
 * Consistency rules implemented here:
 *   - Annotation merges apply the monotonic revision guard (no
 *     "first response wins").
 *   - The original SavedItem object is never replaced by metadata updates;
 *     metadata lives in separate maps keyed by item id.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { listAnnotations, listCorrections } from '@/services/annotations/annotationsService';
import {
  isNewerAnnotation,
  resolveEffectiveMetadata,
  type EffectiveMetadata,
} from '@/services/annotations/effectiveMetadata';
import { subscribeToEnrichmentUpdates } from '@/services/annotations/enrichmentRealtime';
import {
  listExclusions,
  listMemberships,
} from '@/services/collections/collectionMembershipService';
import { ensureDefaultCollections } from '@/services/collections/collectionsService';
import { listSavedItems } from '@/services/saved-items/savedItemsService';
import { supabase } from '@/services/supabase';
import type { SavedItemAnnotation } from '@/types/annotation';
import type {
  Collection,
  CollectionExclusion,
  CollectionMembership,
} from '@/types/collection';
import type { UserCorrection } from '@/types/correction';
import type { SavedItem } from '@/types/saved-item';

export interface LibraryState {
  loading: boolean;
  error: string | null;

  items: SavedItem[];
  annotationsById: Map<string, SavedItemAnnotation>;
  corrections: UserCorrection[];
  memberships: CollectionMembership[];
  exclusions: CollectionExclusion[];
  collections: Collection[];

  /** Correction-aware metadata per item id (correction > annotation). */
  effectiveById: Map<string, EffectiveMetadata>;

  refresh: () => Promise<void>;
  /** Refreshes metadata only — originals stay untouched on screen. */
  refreshMetadata: () => Promise<void>;

  upsertItem: (item: SavedItem) => void;
  removeItemLocally: (id: string) => void;
}

const LibraryContext = createContext<LibraryState | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<SavedItem[]>([]);
  const [annotationsById, setAnnotationsById] = useState<Map<string, SavedItemAnnotation>>(
    new Map(),
  );
  const [corrections, setCorrections] = useState<UserCorrection[]>([]);
  const [memberships, setMemberships] = useState<CollectionMembership[]>([]);
  const [exclusions, setExclusions] = useState<CollectionExclusion[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const mounted = useRef(true);

  /** Merge fetched annotations, discarding anything with an older revision. */
  const mergeAnnotations = useCallback((incoming: Map<string, SavedItemAnnotation>) => {
    setAnnotationsById((current) => {
      const next = new Map(current);
      for (const [itemId, annotation] of incoming) {
        const existing = next.get(itemId);
        if (!existing || isNewerAnnotation(existing, annotation)) {
          next.set(itemId, annotation);
        }
      }
      return next;
    });
  }, []);

  const refreshMetadata = useCallback(async () => {
    try {
      const [annotations, allCorrections, allMemberships, allExclusions] = await Promise.all([
        listAnnotations(),
        listCorrections(),
        listMemberships(),
        listExclusions(),
      ]);
      if (!mounted.current) return;
      mergeAnnotations(annotations);
      setCorrections(allCorrections);
      setMemberships(allMemberships);
      setExclusions(allExclusions);
    } catch {
      // Metadata refresh failures are silent: originals remain fully usable.
    }
  }, [mergeAnnotations]);

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const [allCollections, allItems] = await Promise.all([
        ensureDefaultCollections(),
        listSavedItems(),
      ]);
      if (!mounted.current) return;
      setCollections(allCollections);
      setItems(allItems);
      await refreshMetadata();
    } catch (err) {
      if (mounted.current) setError((err as Error).message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [refreshMetadata]);

  useEffect(() => {
    mounted.current = true;
    let subscription: { unsubscribe: () => void } | undefined;

    async function start() {
      // Wait for a session (root layout signs in anonymously on first launch).
      for (let attempt = 0; attempt < 20; attempt++) {
        const { data } = await supabase.auth.getSession();
        if (data.session) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      await refresh();
      const { data } = await supabase.auth.getUser();
      const userId = data.user?.id;
      if (userId && mounted.current) {
        subscription = subscribeToEnrichmentUpdates(userId, () => {
          void refreshMetadata();
        });
      }
    }

    void start();
    return () => {
      mounted.current = false;
      subscription?.unsubscribe();
    };
  }, [refresh, refreshMetadata]);

  const upsertItem = useCallback((item: SavedItem) => {
    setItems((current) => {
      const index = current.findIndex((i) => i.id === item.id);
      if (index === -1) return [item, ...current];
      const next = [...current];
      next[index] = item;
      return next;
    });
  }, []);

  const removeItemLocally = useCallback((id: string) => {
    setItems((current) => current.filter((i) => i.id !== id));
  }, []);

  const effectiveById = useMemo(() => {
    const map = new Map<string, EffectiveMetadata>();
    for (const item of items) {
      map.set(
        item.id,
        resolveEffectiveMetadata(
          annotationsById.get(item.id),
          corrections.filter((c) => c.savedItemId === item.id),
        ),
      );
    }
    return map;
  }, [items, annotationsById, corrections]);

  const value = useMemo<LibraryState>(
    () => ({
      loading,
      error,
      items,
      annotationsById,
      corrections,
      memberships,
      exclusions,
      collections,
      effectiveById,
      refresh,
      refreshMetadata,
      upsertItem,
      removeItemLocally,
    }),
    [
      loading, error, items, annotationsById, corrections, memberships,
      exclusions, collections, effectiveById, refresh, refreshMetadata,
      upsertItem, removeItemLocally,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryState {
  const context = useContext(LibraryContext);
  if (!context) {
    throw new Error('useLibrary must be used inside <LibraryProvider>');
  }
  return context;
}
