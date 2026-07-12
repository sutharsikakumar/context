/**
 * Reference implementation of the profile promotion engine (MVP brief §9).
 *
 * The authoritative belief update runs inside the `apply_preference_evidence`
 * SQL RPC (owned by the DB agent). This module is a PURE TypeScript mirror of
 * that logic so the deterministic rules — evidence weighting, EMA short/long
 * term scores, drift, and promotion thresholds — are unit-testable without a
 * database, and so the fake store used in pipeline tests can prove
 * belief-changing behaviour.
 *
 * All constants come from the locked contracts. No Deno/Node APIs.
 */

import {
  BELIEF_SCORE_ALPHA_SHORT_TERM,
  BELIEF_SCORE_BETA_LONG_TERM,
  PROMOTION_RULES,
  type ProfileBeliefStatus,
} from '../contracts/index.ts';
import { clamp } from './evidence.ts';

/** One observation applied to a belief (typically one preference-evidence row). */
export interface EvidenceObservation {
  /** Signed, clamped evidence weight in [-1, 1]. */
  computedWeight: number;
  polarity: -1 | 1;
  /** 0..1 ownership confidence for this observation. */
  ownershipConfidence: number;
  /** ISO 8601 timestamp of when the evidence was observed. */
  observedAt: string;
  /** Explicit user signal, if this observation came from feedback. */
  explicit?: 'confirmed' | 'rejected';
}

/** Mutable belief state (mirrors the persisted `profile_beliefs` columns). */
export interface BeliefState {
  shortTermScore: number;
  longTermScore: number;
  confidence: number;
  status: ProfileBeliefStatus;
  supportingEvidenceCount: number;
  contradictingEvidenceCount: number;
  /** Distinct calendar days (UTC, YYYY-MM-DD) with supporting evidence. */
  supportingDays: string[];
  /** Sum of ownership confidences of supporting evidence (for running average). */
  ownershipConfidenceSum: number;
  firstObservedAt?: string;
  lastObservedAt?: string;
}

/** A fresh belief with no evidence yet. */
export function initialBeliefState(): BeliefState {
  return {
    shortTermScore: 0,
    longTermScore: 0,
    confidence: 0,
    status: 'candidate',
    supportingEvidenceCount: 0,
    contradictingEvidenceCount: 0,
    supportingDays: [],
    ownershipConfidenceSum: 0,
  };
}

/** Exponential moving average step: `alpha * x + (1 - alpha) * prev`. */
export function ema(prev: number, x: number, alpha: number): number {
  return alpha * x + (1 - alpha) * prev;
}

/** Drift between short- and long-term scores. */
export function drift(state: BeliefState): number {
  return Math.abs(state.shortTermScore - state.longTermScore);
}

function utcDay(iso: string): string {
  // YYYY-MM-DD prefix of an ISO timestamp; falls back to the raw string.
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function averageOwnership(state: BeliefState): number {
  if (state.supportingEvidenceCount === 0) return 0;
  return state.ownershipConfidenceSum / state.supportingEvidenceCount;
}

/**
 * Deterministic promotion status from accumulated counters (brief §9). Explicit
 * signals are handled by the caller; this covers the inferred ladder plus
 * contested/shifting overlays.
 */
export function computeInferredStatus(
  state: BeliefState,
  opts: { recentRepeated: boolean },
): ProfileBeliefStatus {
  const supporting = state.supportingEvidenceCount;
  const contradicting = state.contradictingEvidenceCount;
  const distinctDays = state.supportingDays.length;
  const avgOwnership = averageOwnership(state);

  // Contradictory evidence against an otherwise-supported belief → contested.
  if (supporting >= PROMOTION_RULES.emerging.minSupportingSaves && contradicting >= 2) {
    return 'contested';
  }

  // High drift with repeated recent evidence → shifting (preserve history).
  if (
    drift(state) >= PROMOTION_RULES.shiftingDriftThreshold &&
    opts.recentRepeated &&
    supporting >= PROMOTION_RULES.emerging.minSupportingSaves
  ) {
    return 'shifting';
  }

  if (
    supporting >= PROMOTION_RULES.active.minSupportingItems &&
    distinctDays >= PROMOTION_RULES.active.minDistinctDays &&
    avgOwnership >= PROMOTION_RULES.active.minAvgOwnershipConfidence
  ) {
    return 'active';
  }

  if (
    supporting >= PROMOTION_RULES.emerging.minSupportingSaves &&
    distinctDays >= PROMOTION_RULES.emerging.minDistinctDays
  ) {
    return 'emerging';
  }

  return 'candidate';
}

/** Confidence heuristic: volume of supporting evidence scaled by ownership. */
function computeConfidence(state: BeliefState): number {
  const avgOwnership = averageOwnership(state);
  const volume = Math.min(1, state.supportingEvidenceCount / PROMOTION_RULES.active.minSupportingItems);
  return clamp(volume * avgOwnership, 0, 1);
}

/**
 * Apply one observation to a belief and return the updated state. Pure: does
 * not mutate the input.
 *
 * Rules:
 *  - Explicit rejection → `rejected_by_user` (sticky; requires strong new
 *    evidence to leave — see `applyEvidenceBatch`).
 *  - Explicit confirmation → `active` immediately.
 *  - Otherwise the deterministic inferred ladder applies.
 */
export function applyObservation(
  prev: BeliefState,
  obs: EvidenceObservation,
  opts: { recentRepeated: boolean } = { recentRepeated: false },
): BeliefState {
  const next: BeliefState = {
    ...prev,
    supportingDays: [...prev.supportingDays],
  };

  next.shortTermScore = ema(prev.shortTermScore, obs.computedWeight, BELIEF_SCORE_ALPHA_SHORT_TERM);
  next.longTermScore = ema(prev.longTermScore, obs.computedWeight, BELIEF_SCORE_BETA_LONG_TERM);

  if (obs.polarity === 1 && obs.computedWeight > 0) {
    next.supportingEvidenceCount += 1;
    next.ownershipConfidenceSum += clamp(obs.ownershipConfidence, 0, 1);
    const day = utcDay(obs.observedAt);
    if (!next.supportingDays.includes(day)) next.supportingDays.push(day);
  } else if (obs.polarity === -1 || obs.computedWeight < 0) {
    next.contradictingEvidenceCount += 1;
  }

  next.firstObservedAt = prev.firstObservedAt ?? obs.observedAt;
  next.lastObservedAt = obs.observedAt;

  // Status resolution.
  if (obs.explicit === 'rejected') {
    next.status = 'rejected_by_user';
  } else if (prev.status === 'rejected_by_user') {
    // Sticky: only strong new supporting evidence reactivates.
    next.status = obs.computedWeight >= 0.6 ? 'emerging' : 'rejected_by_user';
  } else if (obs.explicit === 'confirmed') {
    next.status = 'active';
  } else {
    next.status = computeInferredStatus(next, opts);
  }

  next.confidence = computeConfidence(next);
  return next;
}

/**
 * Apply an ordered batch of observations (e.g. all evidence for a memory, or a
 * belief recompute). "recentRepeated" is derived: repeated supporting evidence
 * within the batch drives the shifting overlay.
 */
export function applyEvidenceBatch(
  prev: BeliefState,
  observations: EvidenceObservation[],
): BeliefState {
  let state = prev;
  let recentPositive = 0;
  for (const obs of observations) {
    if (obs.computedWeight > 0) recentPositive += 1;
    else recentPositive = 0;
    state = applyObservation(state, obs, { recentRepeated: recentPositive >= 2 });
  }
  return state;
}
