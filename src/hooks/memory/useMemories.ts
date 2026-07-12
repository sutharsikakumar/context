/**
 * Loads and holds the current user's memory cards, newest first, with helpers to
 * upsert (for optimistic creates and realtime/poll updates) and remove.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { MemoryCardDTO } from '@shared/contracts';
import { listMemories } from '@/services/memory';
import type { ListMemoriesOptions } from '@/services/memory';

export interface UseMemoriesResult {
  memories: MemoryCardDTO[];
  loading: boolean;
  error: Error | null;
  refresh: () => Promise<void>;
  /** Insert or replace a card by id, keeping newest-first order. */
  upsertCard: (card: MemoryCardDTO) => void;
  removeCard: (id: string) => void;
}

function sortNewestFirst(cards: MemoryCardDTO[]): MemoryCardDTO[] {
  return [...cards].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
}

export function useMemories(options: ListMemoriesOptions = {}): UseMemoriesResult {
  const [memories, setMemories] = useState<MemoryCardDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const mounted = useRef(true);
  const { limit, createdBefore } = options;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cards = await listMemories({ limit, createdBefore });
      if (mounted.current) setMemories(sortNewestFirst(cards));
    } catch (err) {
      if (mounted.current) setError(err as Error);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [limit, createdBefore]);

  const upsertCard = useCallback((card: MemoryCardDTO) => {
    setMemories((prev) => {
      const idx = prev.findIndex((c) => c.id === card.id);
      const next = idx === -1 ? [card, ...prev] : prev.map((c) => (c.id === card.id ? card : c));
      return sortNewestFirst(next);
    });
  }, []);

  const removeCard = useCallback((id: string) => {
    setMemories((prev) => prev.filter((c) => c.id !== id));
  }, []);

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

  return { memories, loading, error, refresh, upsertCard, removeCard };
}
