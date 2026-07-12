import { describe, it, expect } from 'vitest';
import {
  DEFAULT_POLLING_CONFIG,
  delayForAttempt,
  initialPollingState,
  isTerminalStatus,
  nextPollingStep,
  stopForUnmount,
  type PollingConfig,
} from '../../src/services/memory/polling.ts';
import type { MemoryStatus } from '../../shared/contracts/index.ts';

const fixed: PollingConfig = {
  initialDelayMs: 1000,
  backoffFactor: 2,
  maxDelayMs: 5000,
  maxAttempts: 5,
  strategy: 'fixed',
};

describe('isTerminalStatus', () => {
  it('terminal statuses stop polling', () => {
    for (const s of ['ready', 'needs_review', 'failed'] as MemoryStatus[]) {
      expect(isTerminalStatus(s)).toBe(true);
    }
  });
  it('in-flight statuses keep polling', () => {
    for (const s of ['received', 'uploaded', 'queued', 'processing'] as MemoryStatus[]) {
      expect(isTerminalStatus(s)).toBe(false);
    }
  });
});

describe('nextPollingStep', () => {
  it('stops with reason "terminal" on a terminal status', () => {
    const { state, nextDelayMs } = nextPollingStep(initialPollingState(), 'ready', fixed);
    expect(state.stopped).toBe(true);
    expect(state.stopReason).toBe('terminal');
    expect(state.lastStatus).toBe('ready');
    expect(nextDelayMs).toBeUndefined();
  });

  it('advances and schedules a next poll while in-flight', () => {
    const { state, nextDelayMs } = nextPollingStep(initialPollingState(), 'processing', fixed);
    expect(state.stopped).toBe(false);
    expect(state.attempt).toBe(1);
    expect(nextDelayMs).toBe(1000);
  });

  it('stops with reason "max_attempts" after the cap', () => {
    let state = initialPollingState();
    let steps = 0;
    // Drive with a non-terminal status forever; must stop at the cap.
    while (!state.stopped && steps < 100) {
      state = nextPollingStep(state, 'processing', fixed).state;
      steps += 1;
    }
    expect(state.stopped).toBe(true);
    expect(state.stopReason).toBe('max_attempts');
    expect(state.attempt).toBe(fixed.maxAttempts);
  });

  it('is a no-op once stopped', () => {
    const stopped = nextPollingStep(initialPollingState(), 'failed', fixed).state;
    const again = nextPollingStep(stopped, 'processing', fixed);
    expect(again.state).toBe(stopped);
    expect(again.nextDelayMs).toBeUndefined();
  });

  it('undefined status (transient fetch failure) still advances toward the cap', () => {
    const { state, nextDelayMs } = nextPollingStep(initialPollingState(), undefined, fixed);
    expect(state.attempt).toBe(1);
    expect(state.stopped).toBe(false);
    expect(nextDelayMs).toBe(1000);
  });
});

describe('stopForUnmount', () => {
  it('marks the machine stopped due to unmount', () => {
    const s = stopForUnmount(nextPollingStep(initialPollingState(), 'processing', fixed).state);
    expect(s.stopped).toBe(true);
    expect(s.stopReason).toBe('unmounted');
  });
});

describe('delayForAttempt', () => {
  it('fixed strategy returns a constant clamped delay', () => {
    expect(delayForAttempt(fixed, 0)).toBe(1000);
    expect(delayForAttempt(fixed, 4)).toBe(1000);
  });

  it('exponential strategy grows and clamps to maxDelayMs', () => {
    const cfg = DEFAULT_POLLING_CONFIG;
    expect(delayForAttempt(cfg, 0)).toBe(cfg.initialDelayMs);
    const big = delayForAttempt(cfg, 50);
    expect(big).toBe(cfg.maxDelayMs);
    expect(delayForAttempt(cfg, 1)).toBeGreaterThan(delayForAttempt(cfg, 0));
  });
});
