import { describe, it, expect } from 'vitest';
import { createSequenceGuard } from '../../src/services/memory/sequence-guard.ts';

describe('createSequenceGuard — search out-of-order protection', () => {
  it('the latest issued token is current', () => {
    const g = createSequenceGuard();
    const t1 = g.issue();
    expect(g.isCurrent(t1)).toBe(true);
  });

  it('an earlier request is stale once a newer one is issued', () => {
    const g = createSequenceGuard();
    const first = g.issue();
    const second = g.issue();
    // Simulates a slow first response resolving after the second was issued.
    expect(g.isCurrent(first)).toBe(false);
    expect(g.isCurrent(second)).toBe(true);
  });

  it('invalidate() makes every outstanding token stale', () => {
    const g = createSequenceGuard();
    const t = g.issue();
    g.invalidate();
    expect(g.isCurrent(t)).toBe(false);
  });

  it('tokens are monotonically increasing', () => {
    const g = createSequenceGuard();
    expect(g.issue()).toBeLessThan(g.issue());
  });

  it('out-of-order resolution: only the winner commits', () => {
    const g = createSequenceGuard();
    const committed: string[] = [];
    const a = g.issue();
    const b = g.issue();
    // b resolves first (newest → commits), then a resolves late (stale → drop).
    if (g.isCurrent(b)) committed.push('b');
    if (g.isCurrent(a)) committed.push('a');
    expect(committed).toEqual(['b']);
  });
});
