/** All saved items (View all), newest first, with effective metadata. */

import { useMemo } from 'react';

import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import { useLibrary } from '@/hooks/library/library-context';
import type { SavedItem } from '@/types/saved-item';

export interface SavedItemsResult {
  items: SavedItem[];
  effectiveById: Map<string, EffectiveMetadata>;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useSavedItems(): SavedItemsResult {
  const library = useLibrary();
  const items = useMemo(
    () => [...library.items].sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1)),
    [library.items],
  );
  return {
    items,
    effectiveById: library.effectiveById,
    loading: library.loading,
    error: library.error,
    refresh: library.refresh,
  };
}
