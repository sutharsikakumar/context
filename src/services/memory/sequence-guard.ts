/**
 * Monotonic request-sequence guard. Extracted from `useSearchMemories` so the
 * out-of-order protection (only the latest issued request may commit its result)
 * is pure and unit-testable without rendering the hook.
 *
 * Usage: call `issue()` when starting a request to get a token, then
 * `isCurrent(token)` when the response resolves — apply the result only if true.
 */

export interface SequenceGuard {
  /** Reserves and returns the next monotonically increasing token. */
  issue: () => number;
  /** True when `token` is still the most recently issued one. */
  isCurrent: (token: number) => boolean;
  /** Invalidates all outstanding tokens (e.g. on clear/unmount). */
  invalidate: () => void;
}

export function createSequenceGuard(): SequenceGuard {
  let current = 0;
  return {
    issue: () => ++current,
    isCurrent: (token: number) => token === current,
    invalidate: () => {
      current++;
    },
  };
}
