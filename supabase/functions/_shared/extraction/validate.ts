/**
 * Strict validation + best-effort repair of `MemoryExtraction` (brief §8).
 *
 * Policy: attempt strict validation; if it fails, attempt a bounded repair.
 * Any repair marks the memory for review. Fundamentally unrecoverable output
 * (not an object, no usable text) yields a synthesised low-confidence fallback
 * so the memory is still retrievable but flagged `needs_review`.
 *
 * Pure — no Deno/Node APIs.
 */

import {
  ATTRIBUTION_RATIONALE_CODES,
  CONTENT_TYPES,
  ENTITY_TYPES,
  EVIDENCE_SOURCES,
  EXTRACTION_SCHEMA_VERSION,
  INTEREST_OWNERS,
  PROFILE_FACETS,
  REVIEW_THRESHOLDS,
  SAVE_INTENTS,
  type ContentType,
  type ExtractionInput,
  type MemoryExtraction,
} from '../contracts/index.ts';
import { clamp01 } from '../profile/evidence.ts';

export interface ValidationResult {
  ok: boolean;
  /** Present whenever a usable extraction was produced (strict or repaired). */
  extraction?: MemoryExtraction;
  errors: string[];
  /** True when the raw output required repair or a fallback was synthesised. */
  repaired: boolean;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v)
    ? (v as T)
    : fallback;
}

/**
 * Strict schema check. Returns a list of violations (empty = valid). Does not
 * mutate. Confidence-range and enum violations are treated as errors here; the
 * repair pass coerces them.
 */
export function collectStrictErrors(raw: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(raw)) {
    errors.push('extraction is not an object');
    return errors;
  }
  const e = raw as Record<string, unknown>;

  if (e.schemaVersion !== EXTRACTION_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be '${EXTRACTION_SCHEMA_VERSION}'`);
  }
  if (!(CONTENT_TYPES as readonly string[]).includes(asString(e.contentType))) {
    errors.push('contentType invalid');
  }
  for (const f of ['title', 'summary', 'normalizedText'] as const) {
    if (typeof e[f] !== 'string' || (e[f] as string).trim() === '') {
      errors.push(`${f} must be a non-empty string`);
    }
  }
  if (!Array.isArray(e.entities)) errors.push('entities must be an array');
  if (!Array.isArray(e.topics)) errors.push('topics must be an array');
  if (!Array.isArray(e.aestheticSignals)) errors.push('aestheticSignals must be an array');
  if (!Array.isArray(e.candidateProfileEvidence)) {
    errors.push('candidateProfileEvidence must be an array');
  }
  if (!Array.isArray(e.reviewReasons)) errors.push('reviewReasons must be an array');

  const attribution = e.attribution;
  if (!isObject(attribution)) {
    errors.push('attribution missing');
  } else {
    if (!(INTEREST_OWNERS as readonly string[]).includes(asString(attribution.interestOwner))) {
      errors.push('attribution.interestOwner invalid');
    }
    if (!(SAVE_INTENTS as readonly string[]).includes(asString(attribution.saveIntent))) {
      errors.push('attribution.saveIntent invalid');
    }
    if (typeof attribution.shouldAffectProfile !== 'boolean') {
      errors.push('attribution.shouldAffectProfile must be boolean');
    }
    if (
      !(ATTRIBUTION_RATIONALE_CODES as readonly string[]).includes(
        asString(attribution.rationaleCode),
      )
    ) {
      errors.push('attribution.rationaleCode invalid');
    }
  }

  const oc = e.overallConfidence;
  if (typeof oc !== 'number' || oc < 0 || oc > 1) {
    errors.push('overallConfidence must be a number in [0, 1]');
  }

  return errors;
}

/**
 * Coerce arbitrary model output into a valid `MemoryExtraction`, clamping
 * confidences and dropping malformed entries. Returns null only when `raw` is
 * not an object at all.
 */
export function repairExtraction(raw: unknown): MemoryExtraction | null {
  if (!isObject(raw)) return null;
  const e = raw;

  const entities = Array.isArray(e.entities)
    ? e.entities.filter(isObject).map((ent) => ({
        type: oneOf(ent.type, ENTITY_TYPES, 'other'),
        name: asString(ent.name).trim(),
        canonicalHint: typeof ent.canonicalHint === 'string' ? ent.canonicalHint : undefined,
        attributes: isObject(ent.attributes) ? ent.attributes : undefined,
        confidence: clamp01(ent.confidence as number),
        evidence: isObject(ent.evidence)
          ? {
              source: oneOf(ent.evidence.source, EVIDENCE_SOURCES, 'metadata'),
              excerpt:
                typeof ent.evidence.excerpt === 'string' ? ent.evidence.excerpt : undefined,
              timestampSeconds:
                typeof ent.evidence.timestampSeconds === 'number'
                  ? ent.evidence.timestampSeconds
                  : undefined,
            }
          : undefined,
      }))
        .filter((ent) => ent.name !== '')
    : [];

  const topics = Array.isArray(e.topics)
    ? e.topics
        .filter(isObject)
        .map((t) => ({ label: asString(t.label).trim(), confidence: clamp01(t.confidence as number) }))
        .filter((t) => t.label !== '')
    : [];

  const aestheticSignals = Array.isArray(e.aestheticSignals)
    ? e.aestheticSignals
        .filter(isObject)
        .map((a) => ({ label: asString(a.label).trim(), confidence: clamp01(a.confidence as number) }))
        .filter((a) => a.label !== '')
    : [];

  const candidateProfileEvidence = Array.isArray(e.candidateProfileEvidence)
    ? e.candidateProfileEvidence
        .filter(isObject)
        .map((c) => ({
          facet: oneOf(c.facet, PROFILE_FACETS, 'topic'),
          attribute: asString(c.attribute).trim(),
          polarity: (c.polarity === -1 ? -1 : 1) as -1 | 1,
          context:
            isObject(c.context) ? (c.context as Record<string, string | number | boolean>) : undefined,
          confidence: clamp01(c.confidence as number),
        }))
        .filter((c) => c.attribute !== '')
    : [];

  const attrRaw = isObject(e.attribution) ? e.attribution : {};
  const attribution = {
    interestOwner: oneOf(attrRaw.interestOwner, INTEREST_OWNERS, 'unknown'),
    interestOwnerConfidence: clamp01(attrRaw.interestOwnerConfidence as number),
    saveIntent: oneOf(attrRaw.saveIntent, SAVE_INTENTS, 'unknown'),
    saveIntentConfidence: clamp01(attrRaw.saveIntentConfidence as number),
    shouldAffectProfile: attrRaw.shouldAffectProfile === true,
    profileImpactConfidence: clamp01(attrRaw.profileImpactConfidence as number),
    rationaleCode: oneOf(attrRaw.rationaleCode, ATTRIBUTION_RATIONALE_CODES, 'insufficient_evidence'),
  };

  const temporal = isObject(e.temporal)
    ? {
        startsAt: typeof e.temporal.startsAt === 'string' ? e.temporal.startsAt : undefined,
        endsAt: typeof e.temporal.endsAt === 'string' ? e.temporal.endsAt : undefined,
        deadlineAt: typeof e.temporal.deadlineAt === 'string' ? e.temporal.deadlineAt : undefined,
        isTimeSensitive: e.temporal.isTimeSensitive === true,
        confidence: clamp01(e.temporal.confidence as number),
      }
    : undefined;

  const location = isObject(e.location)
    ? {
        name: typeof e.location.name === 'string' ? e.location.name : undefined,
        address: typeof e.location.address === 'string' ? e.location.address : undefined,
        city: typeof e.location.city === 'string' ? e.location.city : undefined,
        region: typeof e.location.region === 'string' ? e.location.region : undefined,
        country: typeof e.location.country === 'string' ? e.location.country : undefined,
        latitude: typeof e.location.latitude === 'number' ? e.location.latitude : undefined,
        longitude: typeof e.location.longitude === 'number' ? e.location.longitude : undefined,
        confidence: clamp01(e.location.confidence as number),
      }
    : undefined;

  const title = asString(e.title).trim() || 'Untitled memory';
  const summary = asString(e.summary).trim() || title;
  const normalizedText = asString(e.normalizedText).trim() || summary;

  return {
    schemaVersion: EXTRACTION_SCHEMA_VERSION,
    contentType: oneOf<ContentType>(e.contentType, CONTENT_TYPES, 'other'),
    title,
    summary,
    normalizedText,
    language: typeof e.language === 'string' ? e.language : undefined,
    entities,
    topics,
    aestheticSignals,
    temporal,
    location,
    attribution,
    candidateProfileEvidence,
    overallConfidence: clamp01(e.overallConfidence as number),
    reviewReasons: Array.isArray(e.reviewReasons)
      ? e.reviewReasons.filter((r): r is string => typeof r === 'string')
      : [],
  };
}

/**
 * Validate then, if necessary, repair. `repaired` is true when the strict pass
 * failed but a usable object was produced.
 */
export function validateExtraction(raw: unknown): ValidationResult {
  const errors = collectStrictErrors(raw);
  if (errors.length === 0) {
    // Still normalise through repair to clamp confidences defensively, but this
    // is not counted as a repair since strict validation passed.
    const extraction = repairExtraction(raw)!;
    return { ok: true, extraction, errors: [], repaired: false };
  }
  const repaired = repairExtraction(raw);
  if (repaired) {
    return { ok: true, extraction: repaired, errors, repaired: true };
  }
  return { ok: false, errors, repaired: true };
}

/**
 * Synthesised low-confidence extraction used when the provider throws or its
 * output is unrecoverable. The memory remains retrievable (title/summary from
 * available text) but is flagged for review with a zero-impact profile stance.
 */
export function buildFallbackExtraction(input: ExtractionInput): MemoryExtraction {
  const text =
    input.rawText?.trim() ||
    (input.sourceMetadata?.title as string | undefined)?.trim() ||
    (input.sourceMetadata?.description as string | undefined)?.trim() ||
    input.sourceUrl ||
    'Saved item';
  const title = text.slice(0, 80);
  return {
    schemaVersion: EXTRACTION_SCHEMA_VERSION,
    contentType: 'other',
    title,
    summary: text.slice(0, 280),
    normalizedText: text,
    entities: [],
    topics: [],
    aestheticSignals: [],
    attribution: {
      interestOwner: 'unknown',
      interestOwnerConfidence: 0,
      saveIntent: 'unknown',
      saveIntentConfidence: 0,
      shouldAffectProfile: false,
      profileImpactConfidence: 0,
      rationaleCode: 'insufficient_evidence',
    },
    candidateProfileEvidence: [],
    overallConfidence: 0.2,
    reviewReasons: ['extraction_unavailable'],
  };
}

export interface NeedsReviewContext {
  repaired: boolean;
  metadataMissing: boolean;
  sourceIsUrlOnly: boolean;
}

/** Compute needs_review per brief §8, returning the flag and the reasons. */
export function computeNeedsReview(
  extraction: MemoryExtraction,
  ctx: NeedsReviewContext,
): { needsReview: boolean; reasons: string[] } {
  const reasons = new Set<string>(extraction.reviewReasons);

  if (extraction.overallConfidence < REVIEW_THRESHOLDS.overallConfidence) {
    reasons.add('low_overall_confidence');
  }
  const importantLowConf = extraction.entities.some(
    (e) => e.confidence < REVIEW_THRESHOLDS.importantEntityConfidence,
  );
  if (importantLowConf) reasons.add('low_entity_confidence');

  if (
    extraction.temporal?.isTimeSensitive &&
    (extraction.temporal.confidence ?? 0) < REVIEW_THRESHOLDS.importantEntityConfidence
  ) {
    reasons.add('time_sensitive_low_date_confidence');
  }

  const ownershipUnclear =
    extraction.attribution.interestOwner === 'unknown' ||
    extraction.attribution.interestOwnerConfidence < REVIEW_THRESHOLDS.importantEntityConfidence;
  if (ownershipUnclear && extraction.candidateProfileEvidence.length > 0) {
    reasons.add('ownership_unclear_with_profile_evidence');
  }

  if (ctx.repaired) reasons.add('schema_repaired');
  if (ctx.metadataMissing && ctx.sourceIsUrlOnly) reasons.add('source_metadata_unavailable');

  return { needsReview: reasons.size > 0, reasons: [...reasons] };
}
