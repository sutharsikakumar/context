/**
 * LOCKED SHARED CONTRACT — structured extraction schema.
 *
 * Extraction output MUST be schema-constrained structured JSON conforming to
 * `MemoryExtraction`. Prose-only extraction is not accepted anywhere in the
 * pipeline. Validation lives with the processing agent, but the shape is
 * defined here and only here.
 */

import type { ContentType, InterestOwner, SaveIntent } from './memory.ts';

export const EXTRACTION_SCHEMA_VERSION = '1.0' as const;

export const ENTITY_TYPES = [
  'place',
  'event',
  'product',
  'person',
  'organization',
  'topic',
  'date',
  'location',
  'other',
] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];

export const EVIDENCE_SOURCES = [
  'caption',
  'ocr',
  'transcript',
  'visual',
  'metadata',
  'user_text',
] as const;
export type EvidenceSource = (typeof EVIDENCE_SOURCES)[number];

export const ATTRIBUTION_RATIONALE_CODES = [
  'clear_personal_interest',
  'repeated_personal_pattern',
  'explicit_user_statement',
  'likely_for_other_person',
  'likely_work_or_research',
  'temporary_or_unclear',
  'insufficient_evidence',
] as const;
export type AttributionRationaleCode =
  (typeof ATTRIBUTION_RATIONALE_CODES)[number];

export const PROFILE_FACETS = [
  'topic',
  'aesthetic',
  'place',
  'product',
  'activity',
  'budget',
  'temporal',
  'social_context',
] as const;
export type ProfileFacet = (typeof PROFILE_FACETS)[number];

export interface ExtractedEntity {
  type: EntityType;
  name: string;
  canonicalHint?: string;
  attributes?: Record<string, unknown>;
  /** 0..1 */
  confidence: number;
  evidence?: {
    source: EvidenceSource;
    excerpt?: string;
    timestampSeconds?: number;
  };
}

export interface ExtractedTopic {
  label: string;
  /** 0..1 */
  confidence: number;
}

export interface ExtractedAestheticSignal {
  label: string;
  /** 0..1 */
  confidence: number;
}

export interface ExtractedTemporal {
  /** ISO 8601 */
  startsAt?: string;
  /** ISO 8601 */
  endsAt?: string;
  /** ISO 8601 */
  deadlineAt?: string;
  isTimeSensitive: boolean;
  /** 0..1 */
  confidence: number;
}

export interface ExtractedLocation {
  name?: string;
  address?: string;
  city?: string;
  region?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  /** 0..1 */
  confidence: number;
}

export interface ExtractionAttribution {
  interestOwner: InterestOwner;
  /** 0..1 */
  interestOwnerConfidence: number;
  saveIntent: SaveIntent;
  /** 0..1 */
  saveIntentConfidence: number;
  /** Must be false when ownership or intent is unclear. */
  shouldAffectProfile: boolean;
  /** 0..1 */
  profileImpactConfidence: number;
  rationaleCode: AttributionRationaleCode;
}

export interface CandidateProfileEvidence {
  facet: ProfileFacet;
  attribute: string;
  polarity: -1 | 1;
  context?: Record<string, string | number | boolean>;
  /** 0..1 */
  confidence: number;
}

export interface MemoryExtraction {
  schemaVersion: typeof EXTRACTION_SCHEMA_VERSION;
  contentType: ContentType;
  title: string;
  summary: string;
  /** Single normalized searchable representation of the memory. */
  normalizedText: string;
  /** BCP 47 language tag when detectable. */
  language?: string;

  entities: ExtractedEntity[];
  topics: ExtractedTopic[];
  aestheticSignals: ExtractedAestheticSignal[];
  temporal?: ExtractedTemporal;
  location?: ExtractedLocation;
  attribution: ExtractionAttribution;
  candidateProfileEvidence: CandidateProfileEvidence[];

  /** 0..1 */
  overallConfidence: number;
  reviewReasons: string[];
}

/** Input handed to an ExtractionProvider implementation. */
export interface ExtractionInput {
  memoryId: string;
  sourceType: string;
  /** Raw user text, when present. */
  rawText?: string;
  /** Canonicalized source URL, when present. */
  sourceUrl?: string;
  /** Fetched/derived source metadata (OG tags, oEmbed, YouTube metadata…). */
  sourceMetadata?: Record<string, unknown>;
  /** Signed URL to a private asset, for multimodal input. */
  assetSignedUrl?: string;
  mimeType?: string;
  captureContext?: Record<string, unknown>;
}

export interface ExtractionProviderResult {
  extraction: MemoryExtraction;
  usage?: {
    inputUnits?: number;
    outputUnits?: number;
  };
  model: string;
}

export interface ExtractionProvider {
  extract(input: ExtractionInput): Promise<ExtractionProviderResult>;
}

export interface EmbeddingProvider {
  embed(text: string): Promise<{
    vector: number[];
    dimensions: number;
    model: string;
  }>;
}

export const EMBEDDING_DIMENSIONS_DEFAULT = 768;
