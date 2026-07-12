import { describe, it, expect } from 'vitest';
import {
  deriveCardVisualState,
  deriveMemoryCardView,
  type CardVisualState,
} from '../../src/services/memory/card-view.ts';
import type { MemoryStatus } from '../../shared/contracts/index.ts';

function card(status: MemoryStatus, needsReview = false) {
  return { status, needsReview };
}

describe('deriveCardVisualState — six visual states', () => {
  const cases: [MemoryStatus, boolean, CardVisualState][] = [
    ['received', false, 'uploading'],
    ['uploaded', false, 'uploading'],
    ['queued', false, 'queued'],
    ['processing', false, 'processing'],
    ['failed', false, 'failed'],
    ['needs_review', false, 'needs_review'],
    ['ready', false, 'ready'],
    ['ready', true, 'needs_review'], // ready but flagged → needs review
  ];

  it.each(cases)('%s (needsReview=%s) → %s', (status, needsReview, expected) => {
    expect(deriveCardVisualState(card(status, needsReview))).toBe(expected);
  });

  it('reaches the client-only uploading state (M-5 path)', () => {
    expect(deriveCardVisualState(card('received'))).toBe('uploading');
    expect(deriveMemoryCardView(card('received')).showSpinner).toBe(true);
  });
});

describe('deriveMemoryCardView — affordances', () => {
  it('failed offers retry, no spinner, error tone', () => {
    const v = deriveMemoryCardView(card('failed'));
    expect(v.showRetry).toBe(true);
    expect(v.showSpinner).toBe(false);
    expect(v.tone).toBe('error');
    expect(v.isInteractive).toBe(false);
  });

  it('in-flight states show a spinner and never a retry', () => {
    for (const s of ['received', 'uploaded', 'queued', 'processing'] as MemoryStatus[]) {
      const v = deriveMemoryCardView(card(s));
      expect(v.showSpinner).toBe(true);
      expect(v.showRetry).toBe(false);
      expect(v.tone).toBe('progress');
    }
  });

  it('ready is interactive, positive, no review flag', () => {
    const v = deriveMemoryCardView(card('ready'));
    expect(v.isInteractive).toBe(true);
    expect(v.showReview).toBe(false);
    expect(v.tone).toBe('positive');
  });

  it('needs_review shows review affordance and is interactive', () => {
    const v = deriveMemoryCardView(card('needs_review'));
    expect(v.showReview).toBe(true);
    expect(v.isInteractive).toBe(true);
    expect(v.tone).toBe('attention');
  });
});
