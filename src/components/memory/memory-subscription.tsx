/**
 * Headless component that subscribes to processing-status updates for ONE
 * non-terminal memory (Realtime + bounded-polling fallback via
 * `useMemoryRealtime`) and forwards each update to `onUpdate`. Mount one per
 * non-terminal card: when a card reaches a terminal status the screen drops it
 * from the non-terminal set, this unmounts, and the subscription tears down —
 * so we never poll ready/failed memories or the whole list indefinitely.
 */

import type { MemoryCardDTO } from '@shared/contracts';
import { useMemoryRealtime } from '@/hooks/memory/useMemoryRealtime';

export interface MemorySubscriptionProps {
  memoryId: string;
  onUpdate: (card: MemoryCardDTO) => void;
}

export function MemorySubscription({ memoryId, onUpdate }: MemorySubscriptionProps) {
  useMemoryRealtime(memoryId, { onUpdate });
  return null;
}
