import { describe, it, expect } from 'vitest';
import {
  buildEmbeddingRow,
  buildEntityRows,
  buildMemoryUpdatePatch,
  buildTopicRows,
  embeddingInputHash,
} from '../../supabase/functions/process-memory/rows.ts';
import type { MemoryExtraction } from '../../supabase/functions/_shared/contracts/index.ts';

function extraction(): MemoryExtraction {
  return {
    schemaVersion: '1.0',
    contentType: 'place',
    title: 'Blue Bottle',
    summary: 'coffee shop',
    normalizedText: 'Blue Bottle coffee shop',
    entities: [
      { type: 'place', name: '  Blue Bottle ', canonicalHint: 'Blue Bottle Coffee', confidence: 0.9, evidence: { source: 'user_text' } },
      { type: 'other', name: '', confidence: 0.5 },
    ],
    topics: [{ label: ' Coffee ', confidence: 0.8 }, { label: '', confidence: 0.5 }],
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

describe('buildEntityRows', () => {
  it('trims, normalizes, drops empties, and derives canonical_key', () => {
    const rows = buildEntityRows('m', 'u', extraction());
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Blue Bottle');
    expect(rows[0].normalized_name).toBe('blue bottle');
    expect(rows[0].canonical_key).toBe('blue bottle coffee');
    expect(rows[0].memory_id).toBe('m');
    expect(rows[0].user_id).toBe('u');
    expect(rows[0].evidence).toEqual({ source: 'user_text' });
  });
});

describe('buildTopicRows', () => {
  it('trims, normalizes, drops empty labels', () => {
    const rows = buildTopicRows('m', 'u', extraction());
    expect(rows).toHaveLength(1);
    expect(rows[0].label).toBe('Coffee');
    expect(rows[0].normalized_label).toBe('coffee');
    expect(rows[0].topic_type).toBe('semantic');
  });
});

describe('buildMemoryUpdatePatch', () => {
  it('copies the searchable fields plus the full extraction', () => {
    const patch = buildMemoryUpdatePatch(extraction());
    expect(patch.content_type).toBe('place');
    expect(patch.title).toBe('Blue Bottle');
    expect(patch.normalized_text).toBe('Blue Bottle coffee shop');
    expect(patch.overall_confidence).toBe(0.85);
    expect(patch.extraction.schemaVersion).toBe('1.0');
  });
});

describe('embeddingInputHash + buildEmbeddingRow', () => {
  it('hash is deterministic and prefixed', () => {
    expect(embeddingInputHash('abc')).toBe(embeddingInputHash('abc'));
    expect(embeddingInputHash('abc')).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
    expect(embeddingInputHash('abc')).not.toBe(embeddingInputHash('abd'));
  });

  it('builds a row with dimensions derived from the vector', () => {
    const row = buildEmbeddingRow('m', 'u', [0.1, 0.2], 'model-x', embeddingInputHash('t'));
    expect(row.dimensions).toBe(2);
    expect(row.model).toBe('model-x');
    expect(row.memory_id).toBe('m');
  });
});
