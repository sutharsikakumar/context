/**
 * Pure mapping from a memory card's status to its presentational view-model.
 * Keeping this out of the component lets vitest assert the six-state behavior
 * without rendering React Native.
 */

import type { MemoryCardDTO, MemoryStatus } from '@shared/contracts';

export type CardVisualState =
  | 'uploading'
  | 'queued'
  | 'processing'
  | 'ready'
  | 'needs_review'
  | 'failed';

export interface MemoryCardView {
  visualState: CardVisualState;
  statusLabel: string;
  /** Show an activity spinner (work in progress). */
  showSpinner: boolean;
  /** Offer a retry affordance (failed only). */
  showRetry: boolean;
  /** Show the "needs review" affordance. */
  showReview: boolean;
  /** Whether the extraction body (title/summary/topics) is meaningful yet. */
  isInteractive: boolean;
  /** Semantic tone for theming (maps to theme colors in the component). */
  tone: 'neutral' | 'progress' | 'positive' | 'attention' | 'error';
}

/**
 * Derives the visual state. `needs_review` is distinct from `ready` even though
 * both mean processing finished — the card surfaces a review affordance.
 * The `uploading` state is a client-only status used by the optimistic upload
 * card before `ingest-memory` has been called (status `received`/`uploaded`).
 */
export function deriveCardVisualState(card: Pick<MemoryCardDTO, 'status' | 'needsReview'>): CardVisualState {
  const status: MemoryStatus = card.status;
  switch (status) {
    case 'received':
    case 'uploaded':
      return 'uploading';
    case 'queued':
      return 'queued';
    case 'processing':
      return 'processing';
    case 'failed':
      return 'failed';
    case 'needs_review':
      return 'needs_review';
    case 'ready':
      return card.needsReview ? 'needs_review' : 'ready';
    default:
      return 'processing';
  }
}

const STATUS_LABELS: Record<CardVisualState, string> = {
  uploading: 'Uploading…',
  queued: 'Queued',
  processing: 'Processing…',
  ready: 'Ready',
  needs_review: 'Needs review',
  failed: 'Failed',
};

const TONES: Record<CardVisualState, MemoryCardView['tone']> = {
  uploading: 'progress',
  queued: 'progress',
  processing: 'progress',
  ready: 'positive',
  needs_review: 'attention',
  failed: 'error',
};

export function deriveMemoryCardView(
  card: Pick<MemoryCardDTO, 'status' | 'needsReview'>,
): MemoryCardView {
  const visualState = deriveCardVisualState(card);
  const inProgress =
    visualState === 'uploading' || visualState === 'queued' || visualState === 'processing';
  return {
    visualState,
    statusLabel: STATUS_LABELS[visualState],
    showSpinner: inProgress,
    showRetry: visualState === 'failed',
    showReview: visualState === 'needs_review',
    isInteractive: visualState === 'ready' || visualState === 'needs_review',
    tone: TONES[visualState],
  };
}
