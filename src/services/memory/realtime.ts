/**
 * `subscribeToMemory` — live processing-status updates for a single memory.
 *
 * Strategy: subscribe to Supabase Realtime postgres_changes on the memory row
 * AND run a bounded-polling fallback (for environments where Realtime is not
 * enabled). Whichever observes a status first drives the callback. Both stop on
 * a terminal status (`ready` / `needs_review` / `failed`), on reaching the
 * polling attempt cap, and on unsubscribe. It never polls the whole list.
 */

import type { MemoryCardDTO } from '@shared/contracts';
import { supabase } from '@/services/supabase';
import type { MemoryRow } from '@/types/database';
import { getMemory } from './memories';
import { recordAnalyticsEvent } from './analytics';
import { memoryRowToCardDTO } from './transforms';
import {
  DEFAULT_POLLING_CONFIG,
  initialPollingState,
  isTerminalStatus,
  nextPollingStep,
  type PollingConfig,
  type PollingState,
} from './polling';

export interface SubscribeOptions {
  polling?: Partial<PollingConfig>;
  /** Disable the Realtime channel and rely on polling only (e.g. for tests). */
  disableRealtime?: boolean;
}

export type MemoryUpdateCallback = (card: MemoryCardDTO) => void;

/**
 * Subscribes to updates for `memoryId`. Returns an unsubscribe function that
 * tears down the channel and cancels any pending poll. Idempotent.
 */
export function subscribeToMemory(
  memoryId: string,
  onUpdate: MemoryUpdateCallback,
  options: SubscribeOptions = {},
): () => void {
  const config: PollingConfig = { ...DEFAULT_POLLING_CONFIG, ...options.polling };
  let pollState: PollingState = initialPollingState();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let channel: ReturnType<typeof supabase.channel> | undefined;
  let disposed = false;
  let readyEmitted = false;

  const stopEverything = () => {
    if (disposed) return;
    disposed = true;
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (channel) {
      supabase.removeChannel(channel);
      channel = undefined;
    }
  };

  const handleCard = (card: MemoryCardDTO) => {
    if (disposed) return;
    onUpdate(card);
    // Emit the analytics event exactly once, the first time a memory becomes
    // `ready` (M-6). `needs_review`/`failed` are terminal but not "ready".
    if (card.status === 'ready' && !readyEmitted) {
      readyEmitted = true;
      void recordAnalyticsEvent('memory_processing_ready', { memoryId });
    }
    if (isTerminalStatus(card.status)) {
      stopEverything();
    }
  };

  const scheduleNextPoll = (delayMs: number) => {
    if (disposed) return;
    timer = setTimeout(runPoll, delayMs);
  };

  const runPoll = async () => {
    if (disposed) return;
    let card: MemoryCardDTO | null = null;
    try {
      card = await getMemory(memoryId);
    } catch {
      card = null; // transient; the state machine still advances/bounds attempts
    }
    if (disposed) return;
    if (card) handleCard(card);
    if (disposed) return;

    const { state, nextDelayMs } = nextPollingStep(pollState, card?.status, config);
    pollState = state;
    if (!state.stopped && nextDelayMs != null) {
      scheduleNextPoll(nextDelayMs);
    } else if (state.stopped && state.stopReason !== 'terminal') {
      // Give up polling but leave any realtime channel alive until unsubscribe.
      if (timer) clearTimeout(timer);
      timer = undefined;
    }
  };

  // Realtime channel (best-effort; polling covers the gap when it's off).
  if (!options.disableRealtime) {
    channel = supabase
      .channel(`memory:${memoryId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'memories', filter: `id=eq.${memoryId}` },
        (payload: { new: MemoryRow }) => {
          if (payload?.new) handleCard(memoryRowToCardDTO(payload.new));
        },
      )
      .subscribe();
  }

  // Kick off the first poll immediately so callers see current status fast.
  scheduleNextPoll(config.initialDelayMs);

  return stopEverything;
}
