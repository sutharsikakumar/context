import { describe, it, expect } from 'vitest';
import {
  buildFallbackExtraction,
  collectStrictErrors,
  computeNeedsReview,
  repairExtraction,
  validateExtraction,
} from '../../supabase/functions/_shared/extraction/validate.ts';
import type { ExtractionInput, MemoryExtraction } from '../../supabase/functions/_shared/contracts/index.ts';

function validRaw(): unknown {
  return {
    schemaVersion: '1.0',
    contentType: 'place',
    title: 'Blue Bottle',
    summary: 'A coffee shop',
    normalizedText: 'Blue Bottle coffee shop near the park',
    entities: [{ type: 'place', name: 'Blue Bottle', confidence: 0.9 }],
    topics: [{ label: 'coffee', confidence: 0.8 }],
    aestheticSignals: [],
    attribution: {
      interestOwner: 'user',
      interestOwnerConfidence: 0.9,
      saveIntent: 'personal_interest',
      saveIntentConfidence: 0.8,
      shouldAffectProfile: true,
      profileImpactConfidence: 0.8,
      rationaleCode: 'clear_personal_interest',
    },
    candidateProfileEvidence: [],
    overallConfidence: 0.85,
    reviewReasons: [],
  };
}

describe('collectStrictErrors', () => {
  it('accepts a valid extraction', () => {
    expect(collectStrictErrors(validRaw())).toEqual([]);
  });

  it('flags a non-object', () => {
    expect(collectStrictErrors('nope')).toContain('extraction is not an object');
  });

  it('flags bad schema version, content type, and confidence', () => {
    const errs = collectStrictErrors({ ...(validRaw() as object), schemaVersion: '2.0', contentType: 'nope', overallConfidence: 5 });
    expect(errs).toContain("schemaVersion must be '1.0'");
    expect(errs).toContain('contentType invalid');
    expect(errs).toContain('overallConfidence must be a number in [0, 1]');
  });
});

describe('repairExtraction', () => {
  it('coerces enums, clamps confidences, drops empty entities', () => {
    const repaired = repairExtraction({
      schemaVersion: '1.0',
      contentType: 'not-a-type',
      title: 'x',
      summary: 'y',
      normalizedText: 'z',
      entities: [
        { type: 'weird', name: '', confidence: 2 },
        { type: 'place', name: 'Cafe', confidence: 1.5 },
      ],
      topics: [{ label: '', confidence: 0.5 }, { label: 'coffee', confidence: -1 }],
      aestheticSignals: 'bogus',
      attribution: {},
      candidateProfileEvidence: [{ facet: 'nope', attribute: 'x', polarity: 3, confidence: 0.5 }],
      overallConfidence: 9,
      reviewReasons: ['r', 5],
    }) as MemoryExtraction;

    expect(repaired.contentType).toBe('other');
    expect(repaired.entities).toHaveLength(1);
    expect(repaired.entities[0].confidence).toBe(1);
    expect(repaired.topics).toHaveLength(1);
    expect(repaired.topics[0].confidence).toBe(0);
    expect(repaired.aestheticSignals).toEqual([]);
    expect(repaired.candidateProfileEvidence[0].facet).toBe('topic');
    expect(repaired.candidateProfileEvidence[0].polarity).toBe(1);
    expect(repaired.overallConfidence).toBe(1);
    expect(repaired.reviewReasons).toEqual(['r']);
  });

  it('returns null for a non-object', () => {
    expect(repairExtraction(42)).toBeNull();
  });
});

describe('validateExtraction', () => {
  it('passes clean input without marking repaired', () => {
    const r = validateExtraction(validRaw());
    expect(r.ok).toBe(true);
    expect(r.repaired).toBe(false);
    expect(r.extraction?.title).toBe('Blue Bottle');
  });

  it('repairs malformed-but-recoverable input and flags repaired', () => {
    const r = validateExtraction({ ...(validRaw() as object), overallConfidence: 5 });
    expect(r.ok).toBe(true);
    expect(r.repaired).toBe(true);
    expect(r.extraction?.overallConfidence).toBe(1);
  });

  it('fails on a non-object', () => {
    const r = validateExtraction(null);
    expect(r.ok).toBe(false);
    expect(r.extraction).toBeUndefined();
  });
});

describe('buildFallbackExtraction', () => {
  it('synthesises a low-confidence, zero-impact extraction from available text', () => {
    const input: ExtractionInput = { memoryId: 'm', sourceType: 'text', rawText: 'Some saved note' };
    const ext = buildFallbackExtraction(input);
    expect(ext.overallConfidence).toBeLessThan(0.6);
    expect(ext.attribution.shouldAffectProfile).toBe(false);
    expect(ext.reviewReasons).toContain('extraction_unavailable');
    expect(ext.title).toContain('Some saved note');
  });
});

describe('computeNeedsReview', () => {
  const base = validateExtraction(validRaw()).extraction!;

  it('ready when confident and clean', () => {
    const r = computeNeedsReview(base, { repaired: false, metadataMissing: false, sourceIsUrlOnly: false });
    expect(r.needsReview).toBe(false);
  });

  it('flags low overall confidence', () => {
    const r = computeNeedsReview({ ...base, overallConfidence: 0.4 }, { repaired: false, metadataMissing: false, sourceIsUrlOnly: false });
    expect(r.needsReview).toBe(true);
    expect(r.reasons).toContain('low_overall_confidence');
  });

  it('flags schema repair and missing URL metadata', () => {
    const r = computeNeedsReview(base, { repaired: true, metadataMissing: true, sourceIsUrlOnly: true });
    expect(r.reasons).toContain('schema_repaired');
    expect(r.reasons).toContain('source_metadata_unavailable');
  });

  it('flags proposed profile evidence with unclear ownership', () => {
    const ext: MemoryExtraction = {
      ...base,
      attribution: { ...base.attribution, interestOwner: 'unknown', interestOwnerConfidence: 0.3 },
      candidateProfileEvidence: [{ facet: 'topic', attribute: 'coffee', polarity: 1, confidence: 0.8 }],
    };
    const r = computeNeedsReview(ext, { repaired: false, metadataMissing: false, sourceIsUrlOnly: false });
    expect(r.reasons).toContain('ownership_unclear_with_profile_evidence');
  });
});
