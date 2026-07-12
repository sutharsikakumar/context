/**
 * Bounded-polling state machine for memory processing status. Pure and fully
 * unit-testable — no timers, no I/O. `subscribeToMemory` (realtime.ts) drives
 * this to decide when to poll again and when to stop.
 *
 * Requirements (brief §11 "Realtime behavior"):
 *  - Fixed or exponential bounded interval.
 *  - Stop on `ready`, `needs_review`, or `failed` (terminal).
 *  - Stop when the component unmounts (handled by the caller clearing timers).
 *  - Never poll the whole list indefinitely.
 */

import type { MemoryStatus } from '@shared/contracts';

/** Statuses at which processing is finished and polling must stop. */
export const TERMINAL_STATUSES: readonly MemoryStatus[] = [
  'ready',
  'needs_review',
  'failed',
] as const;

/** Statuses that still warrant polling for updates. */
export const IN_FLIGHT_STATUSES: readonly MemoryStatus[] = [
  'received',
  'uploaded',
  'queued',
  'processing',
] as const;

export function isTerminalStatus(status: MemoryStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export interface PollingConfig {
  /** First delay before the initial poll (ms). */
  initialDelayMs: number;
  /** Multiplier applied each attempt when `strategy` is 'exponential'. */
  backoffFactor: number;
  /** Upper bound on any single delay (ms). */
  maxDelayMs: number;
  /** Hard cap on the number of polls before giving up. */
  maxAttempts: number;
  strategy: 'fixed' | 'exponential';
}

export const DEFAULT_POLLING_CONFIG: PollingConfig = {
  initialDelayMs: 1500,
  backoffFactor: 1.6,
  maxDelayMs: 15000,
  maxAttempts: 40,
  strategy: 'exponential',
};

export interface PollingState {
  attempt: number;
  stopped: boolean;
  /** Why polling stopped, if it has. */
  stopReason?: 'terminal' | 'max_attempts' | 'unmounted';
  lastStatus?: MemoryStatus;
}

export function initialPollingState(): PollingState {
  return { attempt: 0, stopped: false };
}

/**
 * Computes the delay (ms) before poll number `attempt` (0-indexed).
 * Exponential: initial * factor^attempt, clamped to maxDelayMs.
 */
export function delayForAttempt(config: PollingConfig, attempt: number): number {
  if (config.strategy === 'fixed') {
    return Math.min(config.initialDelayMs, config.maxDelayMs);
  }
  const raw = config.initialDelayMs * Math.pow(config.backoffFactor, attempt);
  return Math.min(Math.round(raw), config.maxDelayMs);
}

/**
 * Advances the state machine after observing `status`. Returns the next state
 * and, when polling should continue, the delay before the next poll.
 */
export function nextPollingStep(
  state: PollingState,
  status: MemoryStatus | undefined,
  config: PollingConfig = DEFAULT_POLLING_CONFIG,
): { state: PollingState; nextDelayMs?: number } {
  if (state.stopped) {
    return { state };
  }
  if (status && isTerminalStatus(status)) {
    return {
      state: { ...state, stopped: true, stopReason: 'terminal', lastStatus: status },
    };
  }
  const attempt = state.attempt + 1;
  if (attempt >= config.maxAttempts) {
    return {
      state: {
        ...state,
        attempt,
        stopped: true,
        stopReason: 'max_attempts',
        lastStatus: status ?? state.lastStatus,
      },
    };
  }
  return {
    state: { ...state, attempt, lastStatus: status ?? state.lastStatus },
    nextDelayMs: delayForAttempt(config, attempt),
  };
}

/** Marks the machine stopped due to unmount. */
export function stopForUnmount(state: PollingState): PollingState {
  return { ...state, stopped: true, stopReason: 'unmounted' };
}
