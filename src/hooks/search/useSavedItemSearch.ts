/**
 * Search hook. The backend returns ranked saved-item ids; this hook maps them
 * back to original SavedItems for rendering. Missing annotations never break
 * search — unmatched ids are simply skipped.
 */

import { useCallback, useMemo, useState } from 'react';

import { useLibrary } from '@/hooks/library/library-context';
import { getSavedItem } from '@/services/saved-items/savedItemsService';
import { searchSavedItems } from '@/services/search/savedItemSearchService';
import type { SearchSavedItemResult, SearchSavedItemsInput } from '@/types/search';
import type { SavedItem } from '@/types/saved-item';

export interface SavedItemSearchState {
  results: SavedItem[];
  rankedResults: SearchSavedItemResult[];
  hasSearched: boolean;
  loading: boolean;
  error: string | null;
  search: (input: SearchSavedItemsInput) => Promise<void>;
  clear: () => void;
}

export function useSavedItemSearch(): SavedItemSearchState {
  const library = useLibrary();
  const [rankedResults, setRankedResults] = useState<SearchSavedItemResult[]>([]);
  const [fetchedItems, setFetchedItems] = useState<Map<string, SavedItem>>(new Map());
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(
    async (input: SearchSavedItemsInput) => {
      setLoading(true);
      setError(null);
      try {
        const ranked = await searchSavedItems(input);
        setRankedResults(ranked);
        setHasSearched(true);
        // Resolve any ids not present in the local library store.
        const known = new Set(library.items.map((i) => i.id));
        const missing = ranked.filter((r) => !known.has(r.savedItemId));
        if (missing.length > 0) {
          const fetched = await Promise.all(missing.map((r) => getSavedItem(r.savedItemId)));
          setFetchedItems((current) => {
            const next = new Map(current);
            for (const item of fetched) {
              if (item) next.set(item.id, item);
            }
            return next;
          });
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [library.items],
  );

  const clear = useCallback(() => {
    setRankedResults([]);
    setHasSearched(false);
    setError(null);
  }, []);

  const results = useMemo(() => {
    const byId = new Map(library.items.map((i) => [i.id, i]));
    const resolved: SavedItem[] = [];
    for (const ranked of rankedResults) {
      const item = byId.get(ranked.savedItemId) ?? fetchedItems.get(ranked.savedItemId);
      if (item) resolved.push(item);
    }
    return resolved;
  }, [rankedResults, library.items, fetchedItems]);

  return { results, rankedResults, hasSearched, loading, error, search, clear };
}
