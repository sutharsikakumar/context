/**
 * Loads a single memory card by id.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { MemoryCardDTO } from '@shared/contracts';
import { getMemory } from '@/services/memory';

export interface UseMemoryResult {
  memory: MemoryCardDTO | null;
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
}

export function useMemory(memoryId: string | null | undefined): UseMemoryResult {
  const [memory, setMemory] = useState<MemoryCardDTO | null>(null);
  const [loading, setLoading] = useState<boolean>(!!memoryId);
  const [error, setError] = useState<Error | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    if (!memoryId) {
      setMemory(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const card = await getMemory(memoryId);
      if (mounted.current) setMemory(card);
    } catch (err) {
      if (mounted.current) setError(err as Error);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [memoryId]);

  useEffect(() => {
    mounted.current = true;
    // Deferred so the effect itself never sets state synchronously.
    queueMicrotask(() => {
      if (mounted.current) void refresh();
    });
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  return { memory, loading, error, refresh };
}
