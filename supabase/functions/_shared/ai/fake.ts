/**
 * Deterministic fake providers for tests and local development (no network).
 *
 * The fake extractor derives a schema-valid `MemoryExtraction` from simple
 * keyword rules over the input text. The fake embedder hashes text into a
 * reproducible 768-dimensional unit vector. Both are pure/deterministic so the
 * whole pipeline can be proven end-to-end without a model API.
 */

import {
  EMBEDDING_DIMENSIONS_DEFAULT,
  type ContentType,
  type EmbeddingProvider,
  type ExtractionInput,
  type ExtractionProvider,
  type ExtractionProviderResult,
  type MemoryExtraction,
} from '../contracts/index.ts';
import { hashText, mulberry32 } from '../extraction/hash.ts';

export const FAKE_EXTRACTION_MODEL = 'fake-extraction-v1';
export const FAKE_EMBEDDING_MODEL = 'fake-embedding-v1';

interface KeywordRule {
  match: RegExp;
  contentType: ContentType;
  topics: string[];
  entityType: 'place' | 'product' | 'event' | 'topic' | 'organization';
}

const RULES: KeywordRule[] = [
  { match: /\b(cafe|café|coffee|restaurant|bar|ice cream|bakery)\b/i, contentType: 'place', topics: ['food', 'places'], entityType: 'place' },
  { match: /\b(park|museum|beach|trail|hike|gallery)\b/i, contentType: 'place', topics: ['outdoors'], entityType: 'place' },
  { match: /\b(dress|shoes|jacket|watch|bag|furniture|sofa|lamp)\b/i, contentType: 'product', topics: ['shopping'], entityType: 'product' },
  { match: /\b(conference|meetup|event|festival|concert|summit)\b/i, contentType: 'event', topics: ['events'], entityType: 'event' },
  { match: /\b(recipe|dish|meal|cook)\b/i, contentType: 'food', topics: ['food', 'cooking'], entityType: 'topic' },
  { match: /\b(paper|research|study|arxiv)\b/i, contentType: 'research', topics: ['research'], entityType: 'topic' },
  { match: /\b(design|aesthetic|interior|architecture|minimal)\b/i, contentType: 'design_inspiration', topics: ['design'], entityType: 'topic' },
];

function pickText(input: ExtractionInput): string {
  const parts = [
    input.rawText,
    input.sourceMetadata?.title as string | undefined,
    input.sourceMetadata?.description as string | undefined,
    input.sourceMetadata?.readableText as string | undefined,
    input.sourceUrl,
  ].filter((p): p is string => typeof p === 'string' && p.trim() !== '');
  return parts.join('\n').trim();
}

export interface FakeExtractionOptions {
  /** Force `shouldAffectProfile` regardless of heuristics (test hook). */
  forceProfileImpact?: boolean;
  /** Override overall confidence (test hook). */
  overallConfidence?: number;
}

export function fakeExtract(input: ExtractionInput, opts: FakeExtractionOptions = {}): MemoryExtraction {
  const text = pickText(input) || 'Saved item';
  const lower = text.toLowerCase();
  const rule = RULES.find((r) => r.match.test(lower));

  const contentType: ContentType = rule?.contentType ?? 'general_inspiration';
  const topics = (rule?.topics ?? ['general']).map((label, i) => ({
    label,
    confidence: 0.8 - i * 0.05,
  }));

  const entities = rule
    ? [
        {
          type: rule.entityType,
          name: firstNounish(text) ?? topics[0].label,
          confidence: 0.75,
          evidence: { source: (input.rawText ? 'user_text' : 'metadata') as 'user_text' | 'metadata' },
        },
      ]
    : [];

  const title = text.split('\n')[0].slice(0, 80);
  const summary = text.slice(0, 240);

  const looksPersonal = /\b(i|my|me|we|our)\b/i.test(text);
  const looksForOther = /\b(for (my|his|her|their)|gift for|his birthday|her birthday)\b/i.test(text);
  const owner = looksForOther ? 'friend' : looksPersonal ? 'user' : 'unknown';
  const shouldAffectProfile =
    opts.forceProfileImpact ?? (owner === 'user' && entities.length > 0);

  const candidateProfileEvidence = shouldAffectProfile
    ? topics.map((t) => ({
        facet: 'topic' as const,
        attribute: t.label,
        polarity: 1 as const,
        confidence: t.confidence,
      }))
    : [];

  const overallConfidence = opts.overallConfidence ?? (rule ? 0.72 : 0.5);

  return {
    schemaVersion: '1.0',
    contentType,
    title: title || 'Saved item',
    summary: summary || title || 'Saved item',
    normalizedText: text,
    language: 'en',
    entities,
    topics,
    aestheticSignals: rule?.contentType === 'design_inspiration' ? [{ label: 'minimal', confidence: 0.6 }] : [],
    attribution: {
      interestOwner: owner,
      interestOwnerConfidence: owner === 'user' ? 0.8 : owner === 'friend' ? 0.7 : 0.4,
      saveIntent: looksForOther ? 'gift' : looksPersonal ? 'personal_interest' : 'unknown',
      saveIntentConfidence: looksPersonal ? 0.7 : 0.4,
      shouldAffectProfile,
      profileImpactConfidence: shouldAffectProfile ? 0.7 : 0.2,
      rationaleCode: shouldAffectProfile
        ? 'clear_personal_interest'
        : looksForOther
          ? 'likely_for_other_person'
          : 'insufficient_evidence',
    },
    candidateProfileEvidence,
    overallConfidence,
    reviewReasons: [],
  };
}

function firstNounish(text: string): string | undefined {
  const m = text.match(/\b([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)\b/);
  return m ? m[1] : undefined;
}

export class FakeExtractionProvider implements ExtractionProvider {
  constructor(private readonly opts: FakeExtractionOptions = {}) {}
  async extract(input: ExtractionInput): Promise<ExtractionProviderResult> {
    const extraction = fakeExtract(input, this.opts);
    return {
      extraction,
      usage: { inputUnits: pickText(input).length, outputUnits: extraction.normalizedText.length },
      model: FAKE_EXTRACTION_MODEL,
    };
  }
}

/** A fake extractor that always throws — for retry/failure tests. */
export class ThrowingExtractionProvider implements ExtractionProvider {
  constructor(private readonly message = 'simulated provider failure') {}
  extract(): Promise<ExtractionProviderResult> {
    return Promise.reject(new Error(this.message));
  }
}

/** Deterministic 768-dim unit-vector embedding derived from a text hash. */
export function fakeEmbed(text: string, dimensions = EMBEDDING_DIMENSIONS_DEFAULT): number[] {
  const seed = parseInt(hashText(text).slice(0, 8), 16) >>> 0;
  const rand = mulberry32(seed);
  const vec = new Array<number>(dimensions);
  let sumSq = 0;
  for (let i = 0; i < dimensions; i++) {
    const v = rand() * 2 - 1;
    vec[i] = v;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq) || 1;
  for (let i = 0; i < dimensions; i++) vec[i] /= norm;
  return vec;
}

export class FakeEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly dimensions = EMBEDDING_DIMENSIONS_DEFAULT) {}
  async embed(text: string): Promise<{ vector: number[]; dimensions: number; model: string }> {
    return { vector: fakeEmbed(text, this.dimensions), dimensions: this.dimensions, model: FAKE_EMBEDDING_MODEL };
  }
}
