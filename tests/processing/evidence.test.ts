import { describe, it, expect } from 'vitest';
import {
  actionTypeForSave,
  buildPreferenceEvidence,
  clamp,
  clamp01,
  computeEvidenceWeight,
  normalizeAttribute,
  SOURCE_RELIABILITY,
} from '../../supabase/functions/_shared/profile/evidence.ts';
import { ACTION_WEIGHTS, type MemoryExtraction } from '../../supabase/functions/_shared/contracts/index.ts';

function extraction(over: Partial<MemoryExtraction> = {}): MemoryExtraction {
  return {
    schemaVersion: '1.0',
    contentType: 'place',
    title: 't',
    summary: 's',
    normalizedText: 'n',
    entities: [],
    topics: [],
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
    candidateProfileEvidence: [
      { facet: 'topic', attribute: 'Coffee', polarity: 1, confidence: 0.9 },
    ],
    overallConfidence: 0.8,
    reviewReasons: [],
    ...over,
  };
}

describe('clamp helpers', () => {
  it('clamps to range and treats NaN as low', () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp(Number.NaN, 0, 1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(-0.2)).toBe(0);
  });
});

describe('computeEvidenceWeight', () => {
  it('multiplies all factors and applies polarity + source reliability', () => {
    const w = computeEvidenceWeight({
      polarity: 1,
      actionType: 'passive_save',
      extractionConfidence: 1,
      ownershipConfidence: 1,
      intentConfidence: 1,
      sourceReliability: 1,
    });
    expect(w).toBeCloseTo(ACTION_WEIGHTS.passive_save, 10);
  });

  it('a negative action yields a negative weight, clamped to [-1, 1]', () => {
    // Negative actions carry their sign in the action weight, so a normal
    // polarity of 1 with `explicitly_disliked` (-1.0) produces -1.
    const w = computeEvidenceWeight({
      polarity: 1,
      actionType: 'explicitly_disliked',
      extractionConfidence: 1,
      ownershipConfidence: 1,
      intentConfidence: 1,
      sourceReliability: 1,
    });
    expect(w).toBe(-1);
  });

  it('lower source reliability shrinks the weight', () => {
    const base = { polarity: 1 as const, actionType: 'marked_interested' as const, extractionConfidence: 1, ownershipConfidence: 1, intentConfidence: 1 };
    const strong = computeEvidenceWeight({ ...base, sourceReliability: 1 });
    const weak = computeEvidenceWeight({ ...base, sourceReliability: SOURCE_RELIABILITY.instagram });
    expect(weak).toBeLessThan(strong);
    expect(weak).toBeCloseTo(strong * SOURCE_RELIABILITY.instagram, 10);
  });
});

describe('normalizeAttribute', () => {
  it('lowercases, trims, collapses whitespace', () => {
    expect(normalizeAttribute('  Blue   Bottle  ')).toBe('blue bottle');
  });
});

describe('actionTypeForSave', () => {
  it('passive_save for first-party interest', () => {
    expect(actionTypeForSave(extraction())).toBe('passive_save');
  });
  it('saved_for_someone_else for gift intent or non-user owner', () => {
    expect(actionTypeForSave(extraction({ attribution: { ...extraction().attribution, saveIntent: 'gift' } }))).toBe('saved_for_someone_else');
    expect(actionTypeForSave(extraction({ attribution: { ...extraction().attribution, interestOwner: 'friend' } }))).toBe('saved_for_someone_else');
  });
});

describe('buildPreferenceEvidence gating', () => {
  it('produces rows only when shouldAffectProfile and owner=user', () => {
    const rows = buildPreferenceEvidence(extraction(), { memoryId: 'm', userId: 'u', sourceType: 'text' });
    expect(rows).toHaveLength(1);
    expect(rows[0].normalizedAttribute).toBe('coffee');
    expect(rows[0].actionType).toBe('passive_save');
    expect(rows[0].computedWeight).toBeGreaterThan(0);
  });

  it('returns [] when shouldAffectProfile is false', () => {
    const rows = buildPreferenceEvidence(
      extraction({ attribution: { ...extraction().attribution, shouldAffectProfile: false } }),
      { memoryId: 'm', userId: 'u', sourceType: 'text' },
    );
    expect(rows).toHaveLength(0);
  });

  it('returns [] when interest owner is not the user', () => {
    const rows = buildPreferenceEvidence(
      extraction({ attribution: { ...extraction().attribution, interestOwner: 'friend' } }),
      { memoryId: 'm', userId: 'u', sourceType: 'text' },
    );
    expect(rows).toHaveLength(0);
  });

  it('derives a stable dedupe key (idempotency across reprocessing)', () => {
    const a = buildPreferenceEvidence(extraction(), { memoryId: 'm', userId: 'u', sourceType: 'text' });
    const b = buildPreferenceEvidence(extraction(), { memoryId: 'm', userId: 'u', sourceType: 'text' });
    expect(a[0].dedupeKey).toBe(b[0].dedupeKey);
    expect(a[0].dedupeKey).toContain('passive_save');
  });

  it('collapses duplicate candidates within one extraction', () => {
    const ext = extraction({
      candidateProfileEvidence: [
        { facet: 'topic', attribute: 'Coffee', polarity: 1, confidence: 0.9 },
        { facet: 'topic', attribute: 'coffee', polarity: 1, confidence: 0.7 },
      ],
    });
    const rows = buildPreferenceEvidence(ext, { memoryId: 'm', userId: 'u', sourceType: 'text' });
    expect(rows).toHaveLength(1);
  });
});
