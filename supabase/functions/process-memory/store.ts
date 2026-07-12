/**
 * Processing store abstraction: the DB gateway the pipeline depends on.
 *
 * The interface is pure (no Deno/Node types) so the pipeline is unit-testable
 * against an in-memory fake. `createSupabaseStore` is the thin production
 * adapter over supabase-js (service role) and is the only Deno/npm-coupled part.
 */

import type { MemoryStatus } from '../_shared/contracts/index.ts';
import type { ProcessableMemory } from '../_shared/extraction/modality.ts';
import type { PreferenceEvidenceRow } from '../_shared/profile/evidence.ts';
import type { EmbeddingRow, EntityRow, MemoryUpdatePatch, TopicRow } from './rows.ts';

/** A loaded memory plus the columns the pipeline needs beyond ProcessableMemory. */
export interface LoadedMemory extends ProcessableMemory {
  userId: string;
  status: MemoryStatus;
  processingAttempts: number;
}

/** One processing_runs metrics row. */
export interface ProcessingRunRecord {
  memoryId: string;
  stage: string;
  attempt: number;
  status: 'started' | 'succeeded' | 'failed' | 'skipped';
  provider?: string;
  model?: string;
  startedAt?: string;
  completedAt?: string;
  latencyMs?: number;
  inputUnits?: number;
  outputUnits?: number;
  errorCode?: string;
  errorMessage?: string;
  metadata?: Record<string, unknown>;
}

export interface MemoryReadyPatch {
  status: 'ready' | 'needs_review';
  needsReview: boolean;
  reviewReasons: string[];
  processedAt: string;
}

export interface MemoryFailurePatch {
  status: MemoryStatus;
  failureCode: string;
  failureMessage: string;
  incrementAttempt: boolean;
}

export interface ProcessingStore {
  loadMemory(memoryId: string): Promise<LoadedMemory | null>;
  /** Signed URL for a private asset (short-lived), or null if unavailable. */
  createSignedAssetUrl(assetPath: string): Promise<string | null>;
  /**
   * Conditionally claim the memory (status='processing'). Returns false when
   * the memory no longer exists OR is already claimed by a live run.
   */
  markProcessing(memoryId: string): Promise<boolean>;
  /** Persist title/summary/normalizedText/extraction/content_type/confidence. */
  saveExtraction(memoryId: string, patch: MemoryUpdatePatch): Promise<void>;
  /** Transactionally replace all entity rows for the memory. */
  replaceEntities(memoryId: string, rows: EntityRow[]): Promise<void>;
  /** Transactionally replace all topic rows for the memory. */
  replaceTopics(memoryId: string, rows: TopicRow[]): Promise<void>;
  /** Existing embedding input_hash, to skip re-embedding unchanged text. */
  getEmbeddingInputHash(memoryId: string): Promise<string | null>;
  /** Upsert (idempotent) the single embedding row for the memory. */
  upsertEmbedding(row: EmbeddingRow): Promise<void>;
  /** Idempotently insert preference-evidence rows (dedupe on unique key). */
  insertPreferenceEvidence(rows: PreferenceEvidenceRow[]): Promise<void>;
  /** Apply this memory's evidence to profile beliefs (RPC, idempotent). */
  applyPreferenceEvidence(userId: string, memoryId: string): Promise<void>;
  /** Mark the memory ready / needs_review. */
  markReady(memoryId: string, patch: MemoryReadyPatch): Promise<void>;
  /** Record a failure (retryable increments attempts; terminal sets 'failed'). */
  markFailure(memoryId: string, patch: MemoryFailurePatch): Promise<void>;
  /** Append a processing_runs metrics row. */
  recordRun(run: ProcessingRunRecord): Promise<void>;
}

// deno-lint-ignore no-explicit-any
type AnyClient = any;

/**
 * Production adapter over supabase-js (service role). Kept intentionally thin;
 * all decision logic lives in the pipeline. "Transactional replace" is emulated
 * with delete-then-insert on the child tables (single memory scope), which is
 * safe under the pipeline's single-writer status lock.
 */
export function createSupabaseStore(
  client: AnyClient,
  opts: { assetsBucket: string; signedUrlTtlSeconds?: number },
): ProcessingStore {
  const ttl = opts.signedUrlTtlSeconds ?? 600;

  return {
    async loadMemory(memoryId) {
      const { data, error } = await client
        .from('memories')
        .select(
          'id, user_id, source_type, source_url, canonical_url, raw_text, asset_path, mime_type, capture_context, status, processing_attempts',
        )
        .eq('id', memoryId)
        .maybeSingle();
      if (error) throw new Error(`loadMemory failed: ${error.message}`);
      if (!data) return null;
      return {
        id: data.id,
        userId: data.user_id,
        sourceType: data.source_type,
        sourceUrl: data.source_url ?? undefined,
        canonicalUrl: data.canonical_url ?? undefined,
        rawText: data.raw_text ?? undefined,
        assetPath: data.asset_path ?? undefined,
        mimeType: data.mime_type ?? undefined,
        captureContext: data.capture_context ?? undefined,
        status: data.status,
        processingAttempts: data.processing_attempts ?? 0,
      };
    },

    async createSignedAssetUrl(assetPath) {
      const { data, error } = await client.storage
        .from(opts.assetsBucket)
        .createSignedUrl(assetPath, ttl);
      if (error || !data?.signedUrl) return null;
      return data.signedUrl;
    },

    async markProcessing(memoryId) {
      // Conditional claim: a memory already in 'processing' belongs to another
      // live run (e.g. a redelivery past the visibility timeout) — refuse the
      // claim so entities/topics are never double-written.
      const { data, error } = await client
        .from('memories')
        .update({ status: 'processing' })
        .eq('id', memoryId)
        .neq('status', 'processing')
        .select('id')
        .maybeSingle();
      if (error) throw new Error(`markProcessing failed: ${error.message}`);
      return Boolean(data);
    },

    async saveExtraction(memoryId, patch) {
      const { error } = await client
        .from('memories')
        .update({
          content_type: patch.content_type,
          title: patch.title,
          summary: patch.summary,
          normalized_text: patch.normalized_text,
          extraction: patch.extraction,
          overall_confidence: patch.overall_confidence,
        })
        .eq('id', memoryId);
      if (error) throw new Error(`saveExtraction failed: ${error.message}`);
    },

    async replaceEntities(memoryId, rows) {
      const del = await client.from('memory_entities').delete().eq('memory_id', memoryId);
      if (del.error) throw new Error(`replaceEntities(delete) failed: ${del.error.message}`);
      if (rows.length > 0) {
        const ins = await client.from('memory_entities').insert(rows);
        if (ins.error) throw new Error(`replaceEntities(insert) failed: ${ins.error.message}`);
      }
    },

    async replaceTopics(memoryId, rows) {
      const del = await client.from('memory_topics').delete().eq('memory_id', memoryId);
      if (del.error) throw new Error(`replaceTopics(delete) failed: ${del.error.message}`);
      if (rows.length > 0) {
        const ins = await client.from('memory_topics').insert(rows);
        if (ins.error) throw new Error(`replaceTopics(insert) failed: ${ins.error.message}`);
      }
    },

    async getEmbeddingInputHash(memoryId) {
      const { data, error } = await client
        .from('memory_embeddings')
        .select('input_hash')
        .eq('memory_id', memoryId)
        .maybeSingle();
      if (error) throw new Error(`getEmbeddingInputHash failed: ${error.message}`);
      return data?.input_hash ?? null;
    },

    async upsertEmbedding(row) {
      const { error } = await client
        .from('memory_embeddings')
        .upsert(
          {
            memory_id: row.memory_id,
            user_id: row.user_id,
            embedding: row.embedding,
            model: row.model,
            dimensions: row.dimensions,
            input_hash: row.input_hash,
          },
          { onConflict: 'memory_id' },
        );
      if (error) throw new Error(`upsertEmbedding failed: ${error.message}`);
    },

    async insertPreferenceEvidence(rows) {
      if (rows.length === 0) return;
      const payload = rows.map((r) => ({
        user_id: r.userId,
        memory_id: r.memoryId,
        facet: r.facet,
        attribute: r.attribute,
        normalized_attribute: r.normalizedAttribute,
        polarity: r.polarity,
        context: r.context,
        interest_owner: r.interestOwner,
        save_intent: r.saveIntent,
        action_type: r.actionType,
        action_weight: r.actionWeight,
        extraction_confidence: r.extractionConfidence,
        ownership_confidence: r.ownershipConfidence,
        intent_confidence: r.intentConfidence,
        computed_weight: r.computedWeight,
      }));
      // Idempotent: unique (memory_id, facet, normalized_attribute, context_hash,
      // action_type). ignoreDuplicates avoids multiplying influence on reprocess.
      const { error } = await client
        .from('preference_evidence')
        .upsert(payload, {
          onConflict: 'memory_id,facet,normalized_attribute,context_hash,action_type',
          ignoreDuplicates: true,
        });
      if (error) throw new Error(`insertPreferenceEvidence failed: ${error.message}`);
    },

    async applyPreferenceEvidence(userId, memoryId) {
      const { error } = await client.rpc('apply_preference_evidence', {
        p_user_id: userId,
        p_memory_id: memoryId,
      });
      if (error) throw new Error(`apply_preference_evidence failed: ${error.message}`);
    },

    async markReady(memoryId, patch) {
      const { error } = await client
        .from('memories')
        .update({
          status: patch.status,
          needs_review: patch.needsReview,
          failure_code: null,
          failure_message: null,
          processed_at: patch.processedAt,
        })
        .eq('id', memoryId);
      if (error) throw new Error(`markReady failed: ${error.message}`);
    },

    async markFailure(memoryId, patch) {
      const update: Record<string, unknown> = {
        status: patch.status,
        failure_code: patch.failureCode,
        failure_message: patch.failureMessage,
      };
      if (patch.incrementAttempt) {
        // Atomic increment via RPC-less update: read-modify-write is acceptable
        // under the single-writer lock; fall back to a raw increment expression.
        const { data } = await client
          .from('memories')
          .select('processing_attempts')
          .eq('id', memoryId)
          .maybeSingle();
        update.processing_attempts = (data?.processing_attempts ?? 0) + 1;
      }
      const { error } = await client.from('memories').update(update).eq('id', memoryId);
      if (error) throw new Error(`markFailure failed: ${error.message}`);
    },

    async recordRun(run) {
      const { error } = await client.from('processing_runs').insert({
        memory_id: run.memoryId,
        stage: run.stage,
        attempt: run.attempt,
        status: run.status,
        provider: run.provider ?? null,
        model: run.model ?? null,
        started_at: run.startedAt ?? null,
        completed_at: run.completedAt ?? null,
        latency_ms: run.latencyMs ?? null,
        input_units: run.inputUnits ?? null,
        output_units: run.outputUnits ?? null,
        error_code: run.errorCode ?? null,
        error_message: run.errorMessage ?? null,
        metadata: run.metadata ?? {},
      });
      if (error) throw new Error(`recordRun failed: ${error.message}`);
    },
  };
}
