/**
 * Subscribes to processing-status updates for a single memory (Realtime with
 * bounded-polling fallback). Automatically tears down on unmount or when the id
 * changes. Optionally forwards each update to a caller callback (e.g. to upsert
 * into a list).
 */

import { useEffect, useRef, useState } from 'react';

import type { MemoryCardDTO } from '@shared/contracts';
import { subscribeToMemory, type SubscribeOptions } from '@/services/memory';

export interface UseMemoryRealtimeOptions extends SubscribeOptions {
  enabled?: boolean;
  onUpdate?: (card: MemoryCardDTO) => void;
}

export interface UseMemoryRealtimeResult {
  card: MemoryCardDTO | null;
}

export function useMemoryRealtime(
  memoryId: string | null | undefined,
  options: UseMemoryRealtimeOptions = {},
): UseMemoryRealtimeResult {
  const [card, setCard] = useState<MemoryCardDTO | null>(null);
  const { enabled = true, onUpdate, polling, disableRealtime } = options;

  // Keep the latest onUpdate without re-subscribing on every render.
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  });

  useEffect(() => {
    if (!memoryId || !enabled) return;
    const unsubscribe = subscribeToMemory(
      memoryId,
      (next) => {
        setCard(next);
        onUpdateRef.current?.(next);
      },
      { polling, disableRealtime },
    );
    return unsubscribe;
    // polling/disableRealtime are config; changing them should re-subscribe.
  }, [memoryId, enabled, polling, disableRealtime]);

  return { card };
}
