/**
 * Pure DB-row builders for the processing pipeline. No Deno/Node APIs, so these
 * are unit-testable and reused by the store implementation.
 */

import type { MemoryExtraction } from '../_shared/contracts/index.ts';
import { hashText } from '../_shared/extraction/hash.ts';
import { normalizeAttribute } from '../_shared/profile/evidence.ts';

export interface EntityRow {
  memory_id: string;
  user_id: string;
  entity_type: string;
  name: string;
  normalized_name: string;
  canonical_key: string | null;
  attributes: Record<string, unknown>;
  confidence: number;
  evidence: Record<string, unknown> | null;
}

export interface TopicRow {
  memory_id: string;
  user_id: string;
  label: string;
  normalized_label: string;
  confidence: number;
  topic_type: string;
}

export interface EmbeddingRow {
  memory_id: string;
  user_id: string;
  embedding: number[];
  model: string;
  dimensions: number;
  input_hash: string;
}

/** Update patch applied to the `memories` row after a successful extraction. */
export interface MemoryUpdatePatch {
  content_type: string;
  title: string;
  summary: string;
  normalized_text: string;
  extraction: MemoryExtraction;
  overall_confidence: number;
}

export function buildEntityRows(
  memoryId: string,
  userId: string,
  extraction: MemoryExtraction,
): EntityRow[] {
  return extraction.entities
    .filter((e) => e.name && e.name.trim() !== '')
    .map((e) => ({
      memory_id: memoryId,
      user_id: userId,
      entity_type: e.type,
      name: e.name.trim(),
      normalized_name: normalizeAttribute(e.name),
      canonical_key: e.canonicalHint ? normalizeAttribute(e.canonicalHint) : null,
      attributes: (e.attributes ?? {}) as Record<string, unknown>,
      confidence: e.confidence,
      evidence: e.evidence ? (e.evidence as unknown as Record<string, unknown>) : null,
    }));
}

export function buildTopicRows(
  memoryId: string,
  userId: string,
  extraction: MemoryExtraction,
): TopicRow[] {
  return extraction.topics
    .filter((t) => t.label && t.label.trim() !== '')
    .map((t) => ({
      memory_id: memoryId,
      user_id: userId,
      label: t.label.trim(),
      normalized_label: normalizeAttribute(t.label),
      confidence: t.confidence,
      topic_type: 'semantic',
    }));
}

export function buildMemoryUpdatePatch(extraction: MemoryExtraction): MemoryUpdatePatch {
  return {
    content_type: extraction.contentType,
    title: extraction.title,
    summary: extraction.summary,
    normalized_text: extraction.normalizedText,
    extraction,
    overall_confidence: extraction.overallConfidence,
  };
}

/** Deterministic hash of the text handed to the embedding provider. */
export function embeddingInputHash(normalizedText: string): string {
  return `fnv1a64:${hashText(normalizedText)}`;
}

export function buildEmbeddingRow(
  memoryId: string,
  userId: string,
  vector: number[],
  model: string,
  inputHash: string,
): EmbeddingRow {
  return {
    memory_id: memoryId,
    user_id: userId,
    embedding: vector,
    model,
    dimensions: vector.length,
    input_hash: inputHash,
  };
}
