/**
 * Preference-evidence construction and weighting (MVP brief §9).
 *
 * Pure, auditable rules — never hidden inside a prompt. No Deno/Node APIs, so
 * this module is unit-testable under vitest. All weights come from the locked
 * contracts (`ACTION_WEIGHTS`), never from local magic numbers.
 */

import {
  ACTION_WEIGHTS,
  type ActionType,
  type EvidenceWeightInput,
  type MemoryExtraction,
  type MemorySourceType,
} from '../contracts/index.ts';
import { hashJson } from '../extraction/hash.ts';

/** Clamp a number to [lo, hi]. */
export function clamp(n: number, lo: number, hi: number): number {
  if (Number.isNaN(n)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

/** Clamp to the [0, 1] confidence range, treating invalid input as 0. */
export function clamp01(n: number): number {
  return clamp(typeof n === 'number' ? n : 0, 0, 1);
}

/**
 * Per-source-type reliability multiplier. First-party captures (typed text,
 * user photos/screenshots) are trusted more than third-party links whose
 * metadata may be partial or promotional.
 */
export const SOURCE_RELIABILITY: Record<MemorySourceType, number> = {
  text: 1.0,
  image: 0.9,
  screenshot: 0.9,
  photo: 0.9,
  file: 0.8,
  video: 0.8,
  web_url: 0.75,
  youtube: 0.7,
  instagram: 0.6,
  unknown: 0.5,
};

/**
 * computedWeight =
 *   polarity * actionWeight * extractionConfidence *
 *   ownershipConfidence * intentConfidence * sourceReliability
 *
 * Result is clamped to [-1, 1] (see contract). Every factor except polarity
 * and actionWeight is a confidence in [0, 1]; actionWeight itself already
 * carries sign for negative actions.
 */
export function computeEvidenceWeight(input: EvidenceWeightInput): number {
  const actionWeight = ACTION_WEIGHTS[input.actionType];
  const sourceReliability = clamp01(input.sourceReliability ?? 1.0);
  const raw =
    input.polarity *
    actionWeight *
    clamp01(input.extractionConfidence) *
    clamp01(input.ownershipConfidence) *
    clamp01(input.intentConfidence) *
    sourceReliability;
  return clamp(raw, -1, 1);
}

/** Normalised attribute/label: lowercase, trimmed, whitespace-collapsed. */
export function normalizeAttribute(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** A preference-evidence row ready to persist (mirrors `preference_evidence`). */
export interface PreferenceEvidenceRow {
  memoryId: string;
  userId: string;
  facet: string;
  attribute: string;
  normalizedAttribute: string;
  polarity: -1 | 1;
  context: Record<string, unknown>;
  interestOwner: string;
  saveIntent: string;
  actionType: ActionType;
  actionWeight: number;
  extractionConfidence: number;
  ownershipConfidence: number;
  intentConfidence: number;
  computedWeight: number;
  /**
   * Idempotency key: reprocessing the same memory must not create duplicate or
   * multiply-counted evidence. Keyed on memory + facet + normalized attribute +
   * context + action type (brief §9 "Idempotency").
   */
  dedupeKey: string;
}

export interface BuildEvidenceOptions {
  memoryId: string;
  userId: string;
  sourceType: MemorySourceType;
}

/**
 * Decide the action type for a freshly-saved memory. Ingestion is a passive
 * save; if the item is clearly for another person it carries zero profile
 * impact (`saved_for_someone_else`). Explicit-confirmation / dislike actions
 * arrive later via the feedback path, not here.
 */
export function actionTypeForSave(
  extraction: MemoryExtraction,
): ActionType {
  const owner = extraction.attribution.interestOwner;
  if (owner !== 'user' && owner !== 'unknown') return 'saved_for_someone_else';
  if (extraction.attribution.saveIntent === 'gift') return 'saved_for_someone_else';
  return 'passive_save';
}

/**
 * Build eligible preference-evidence rows from an extraction. Gating rules
 * (brief §8/§9):
 *  - Only when `attribution.shouldAffectProfile` is true.
 *  - Only for first-party interest (owner `user`); other owners never affect
 *    the profile.
 *  - Each candidate must carry observable content (a non-empty attribute).
 *
 * Rows are deterministic and idempotent (stable `dedupeKey`).
 */
export function buildPreferenceEvidence(
  extraction: MemoryExtraction,
  opts: BuildEvidenceOptions,
): PreferenceEvidenceRow[] {
  const attribution = extraction.attribution;
  if (!attribution.shouldAffectProfile) return [];
  if (attribution.interestOwner !== 'user') return [];

  const actionType = actionTypeForSave(extraction);
  const sourceReliability = SOURCE_RELIABILITY[opts.sourceType] ?? 0.5;
  const ownershipConfidence = clamp01(attribution.interestOwnerConfidence);
  const intentConfidence = clamp01(attribution.saveIntentConfidence);

  const rows: PreferenceEvidenceRow[] = [];
  const seen = new Set<string>();

  for (const candidate of extraction.candidateProfileEvidence ?? []) {
    const attribute = (candidate.attribute ?? '').trim();
    if (!attribute) continue;
    const polarity: -1 | 1 = candidate.polarity === -1 ? -1 : 1;
    const normalizedAttribute = normalizeAttribute(attribute);
    const context = (candidate.context ?? {}) as Record<string, unknown>;
    const extractionConfidence = clamp01(candidate.confidence);

    const dedupeKey = [
      opts.memoryId,
      candidate.facet,
      normalizedAttribute,
      hashJson(context),
      actionType,
    ].join('|');
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    rows.push({
      memoryId: opts.memoryId,
      userId: opts.userId,
      facet: candidate.facet,
      attribute,
      normalizedAttribute,
      polarity,
      context,
      interestOwner: attribution.interestOwner,
      saveIntent: attribution.saveIntent,
      actionType,
      actionWeight: ACTION_WEIGHTS[actionType],
      extractionConfidence,
      ownershipConfidence,
      intentConfidence,
      computedWeight: computeEvidenceWeight({
        polarity,
        actionType,
        extractionConfidence,
        ownershipConfidence,
        intentConfidence,
        sourceReliability,
      }),
      dedupeKey,
    });
  }

  return rows;
}
