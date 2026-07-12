/**
 * Search hook. Search is explicit (call `search`) — not a chat. Results are
 * card DTOs (with score + match reasons) that replace the browsing grid.
 */

import { useCallback, useRef, useState } from 'react';

import type {
  SearchMemoriesRequest,
  SearchResultItem,
} from '@shared/contracts';
import { searchMemories } from '@/services/memory';
import { createSequenceGuard } from '@/services/memory/sequence-guard';

export interface UseSearchMemoriesResult {
  results: SearchResultItem[];
  query: string;
  loading: boolean;
  error: Error | null;
  /** Whether a search has been executed (distinguishes empty-results from idle). */
  hasSearched: boolean;
  search: (query: string, filters?: SearchMemoriesRequest['filters']) => Promise<void>;
  clear: () => void;
}

export function useSearchMemories(): UseSearchMemoriesResult {
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const mounted = useRef(true);
  // Guards against out-of-order responses when searches overlap.
  const guard = useRef(createSequenceGuard());

  const search = useCallback(
    async (nextQuery: string, filters?: SearchMemoriesRequest['filters']) => {
      const trimmed = nextQuery.trim();
      setQuery(nextQuery);
      if (!trimmed) {
        guard.current.invalidate();
        setResults([]);
        setHasSearched(false);
        return;
      }
      const token = guard.current.issue();
      setLoading(true);
      setError(null);
      try {
        const res = await searchMemories({ query: trimmed, filters });
        if (mounted.current && guard.current.isCurrent(token)) {
          setResults(res.results);
          setHasSearched(true);
        }
      } catch (err) {
        if (mounted.current && guard.current.isCurrent(token)) {
          setError(err as Error);
          setResults([]);
          setHasSearched(true);
        }
      } finally {
        if (mounted.current && guard.current.isCurrent(token)) setLoading(false);
      }
    },
    [],
  );

  const clear = useCallback(() => {
    guard.current.invalidate();
    setResults([]);
    setQuery('');
    setError(null);
    setHasSearched(false);
    setLoading(false);
  }, []);

  return { results, query, loading, error, hasSearched, search, clear };
}
