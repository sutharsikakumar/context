/**
 * LOCKED SHARED CONTRACT — profile evidence, beliefs, feedback.
 *
 * The promotion engine must be implemented as auditable rules using these
 * constants — never as hidden prompt behavior. All weights/thresholds live
 * here (mirrored into DB config where the RPC needs them) so there is one
 * tunable source.
 */

import type { InterestOwner, SaveIntent } from './memory.ts';
import type { ProfileFacet } from './extraction.ts';

export const PROFILE_BELIEF_STATUSES = [
  'candidate',
  'emerging',
  'active',
  'contested',
  'shifting',
  'dormant',
  'superseded',
  'rejected_by_user',
] as const;
export type ProfileBeliefStatus = (typeof PROFILE_BELIEF_STATUSES)[number];

export const FEEDBACK_EVENT_TYPES = [
  'memory_opened',
  'memory_search_selected',
  'memory_marked_useful',
  'memory_marked_not_relevant',
  'extraction_corrected',
  'profile_confirmed',
  'profile_rejected',
  'saved_for_someone_else',
  'visited',
  'purchased',
  'completed',
] as const;
export type FeedbackEventType = (typeof FEEDBACK_EVENT_TYPES)[number];

/**
 * Action weights (MVP brief §9). `saved_for_someone_else` has zero profile
 * impact by design. Range: [-1, 1].
 */
export const ACTION_WEIGHTS = {
  passive_save: 0.1,
  repeated_save: 0.18,
  searched_and_selected: 0.3,
  opened_after_resurfacing: 0.35,
  marked_interested: 0.65,
  explicitly_confirmed: 1.0,
  visited_or_completed: 1.0,
  purchased: 1.0,
  dismissed_repeatedly: -0.3,
  marked_not_interested: -0.85,
  explicitly_disliked: -1.0,
  saved_for_someone_else: 0.0,
} as const;
export type ActionType = keyof typeof ACTION_WEIGHTS;

/**
 * computedWeight =
 *   polarity * actionWeight * extractionConfidence *
 *   ownershipConfidence * intentConfidence * sourceReliability
 * Every factor except polarity/actionWeight is in [0, 1];
 * the result is clamped to [-1, 1].
 */
export interface EvidenceWeightInput {
  polarity: -1 | 1;
  actionType: ActionType;
  extractionConfidence: number;
  ownershipConfidence: number;
  intentConfidence: number;
  /** Default 1.0 for first-party saves. */
  sourceReliability?: number;
}

/** Exponential moving average factors for belief scores. */
export const BELIEF_SCORE_ALPHA_SHORT_TERM = 0.35;
export const BELIEF_SCORE_BETA_LONG_TERM = 0.08;

/** Promotion thresholds (MVP brief §9). Deterministic, auditable. */
export const PROMOTION_RULES = {
  emerging: { minSupportingSaves: 3, minDistinctDays: 2 },
  active: {
    minSupportingItems: 5,
    minDistinctDays: 3,
    minAvgOwnershipConfidence: 0.7,
  },
  /** |shortTerm - longTerm| above this with repeated recent evidence → shifting. */
  shiftingDriftThreshold: 0.4,
} as const;

/** needs_review policy thresholds (MVP brief §8). */
export const REVIEW_THRESHOLDS = {
  overallConfidence: 0.6,
  importantEntityConfidence: 0.6,
} as const;

export interface PreferenceEvidenceDTO {
  id: string;
  memoryId?: string;
  facet: ProfileFacet;
  attribute: string;
  polarity: -1 | 1;
  context: Record<string, unknown>;
  interestOwner: InterestOwner;
  saveIntent: SaveIntent;
  actionType: ActionType;
  computedWeight: number;
  createdAt: string;
}

export interface ProfileBeliefDTO {
  id: string;
  facet: ProfileFacet;
  attribute: string;
  context: Record<string, unknown>;
  shortTermScore: number;
  longTermScore: number;
  confidence: number;
  status: ProfileBeliefStatus;
  supportingEvidenceCount: number;
  contradictingEvidenceCount: number;
  firstObservedAt?: string;
  lastObservedAt?: string;
}

export interface SubmitFeedbackRequest {
  eventType: FeedbackEventType;
  memoryId?: string;
  beliefId?: string;
  payload?: Record<string, unknown>;
  /** Prevents double-counting on retry. */
  idempotencyKey?: string;
}
