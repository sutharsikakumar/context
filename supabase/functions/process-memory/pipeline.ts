/**
 * Memory processing state machine (brief §8, 16 stages).
 *
 * Pure orchestration: depends only on injected providers + a `ProcessingStore`
 * and (optionally) a metadata fetcher, so the entire pipeline is unit-testable
 * against an in-memory store and the deterministic fake providers — no network,
 * no Deno APIs.
 *
 * Stages (brief §8):
 *   1  claim message            (handled by the consumer, before this call)
 *   2  lock via status→processing
 *   3  mark processing run started
 *   4  load source + signed asset URL
 *   5  build modality-specific model input
 *   6  extract strict structured JSON
 *   7  validate extraction schema
 *   8  store title/summary/normalized text/extraction
 *   9  replace entity + topic rows transactionally
 *   10 generate embedding from normalized text
 *   11 store embedding
 *   12 create eligible preference evidence
 *   13 apply evidence to profile beliefs (RPC)
 *   14 set ready | needs_review
 *   15 archive queue message     (handled by the consumer, after this call)
 *   16 record latency/model/units/outcome
 *
 * Retry / terminal failure semantics per §8:
 *   - Retryable failure: increment attempt, record failure, status→queued,
 *     leave the message for redelivery (do not duplicate entities/evidence).
 *   - Terminal failure (attempts exhausted): status→failed, user-safe code,
 *     archive the message.
 */

import type {
  ExtractionProvider,
  EmbeddingProvider,
  MemorySourceType,
  MemoryStatus,
} from '../_shared/contracts/index.ts';
import { buildExtractionInput, detectModality, isUrlOnlyModality, type Modality } from '../_shared/extraction/modality.ts';
import type { SourceMetadata } from '../_shared/extraction/metadata.ts';
import { computeNeedsReview, validateExtraction } from '../_shared/extraction/validate.ts';
import { buildPreferenceEvidence } from '../_shared/profile/evidence.ts';
import {
  buildEmbeddingRow,
  buildEntityRows,
  buildMemoryUpdatePatch,
  buildTopicRows,
  embeddingInputHash,
} from './rows.ts';
import type { LoadedMemory, ProcessingStore } from './store.ts';

export type ProcessOutcome = 'ready' | 'needs_review' | 'failed' | 'retry' | 'skipped';

export interface ProcessResult {
  outcome: ProcessOutcome;
  memoryId: string;
  status?: MemoryStatus;
  reviewReasons?: string[];
  error?: string;
  /** Whether the queue message should be archived (true) or left to retry. */
  archive: boolean;
  attempt: number;
}

export interface FetchMetadataFn {
  (memory: LoadedMemory, modality: Modality): Promise<SourceMetadata | undefined>;
}

export interface ProcessMemoryDeps {
  store: ProcessingStore;
  extraction: ExtractionProvider;
  embedding: EmbeddingProvider;
  /** Fetches web/YouTube/Instagram metadata; omitted → no online metadata. */
  fetchMetadata?: FetchMetadataFn;
  now?: () => Date;
  maxAttempts: number;
  /** Provider label for processing_runs metrics. */
  providerName?: string;
}

const USER_SAFE_FAILURE_CODE = 'processing_failed';

/** Process a single memory through the full pipeline. Never throws. */
export async function processMemory(
  memoryId: string,
  deps: ProcessMemoryDeps,
  opts?: { reprocess?: boolean },
): Promise<ProcessResult> {
  const now = deps.now ?? (() => new Date());
  const providerName = deps.providerName ?? 'fake';

  // Stage 4 (partial): load source.
  const memory = await deps.store.loadMemory(memoryId);
  if (!memory) {
    // Referenced memory no longer exists (deleted). Archive the message.
    return { outcome: 'skipped', memoryId, archive: true, attempt: 0 };
  }

  // Already terminal: the queue path archives without reprocessing. Only the
  // manual dev trigger (opts.reprocess) may run a terminal memory again.
  if (
    !opts?.reprocess &&
    (memory.status === 'ready' || memory.status === 'needs_review' || memory.status === 'failed')
  ) {
    return { outcome: 'skipped', memoryId, archive: true, attempt: memory.processingAttempts };
  }

  // This attempt number (1-based). Terminal when it reaches maxAttempts.
  const attempt = memory.processingAttempts + 1;
  const startedAt = now().toISOString();

  try {
    // Stage 2: lock via conditional status transition. A refused claim means
    // another run is live on this memory — leave the message for redelivery
    // (do NOT archive); the live run or the poison guard resolves it.
    const locked = await deps.store.markProcessing(memoryId);
    if (!locked) {
      return { outcome: 'skipped', memoryId, archive: false, attempt };
    }

    // Stage 3: mark processing run started.
    await deps.store.recordRun({
      memoryId,
      stage: 'extract',
      attempt,
      status: 'started',
      provider: providerName,
      startedAt,
    });

    // Stages 4–5: modality, metadata, signed asset URL, model input.
    const modality = detectModality(memory);
    let metadata: SourceMetadata | undefined;
    if (deps.fetchMetadata && isUrlOnlyModality(modality)) {
      metadata = await deps.fetchMetadata(memory, modality);
    }
    let assetSignedUrl: string | undefined;
    if (memory.assetPath) {
      assetSignedUrl = (await deps.store.createSignedAssetUrl(memory.assetPath)) ?? undefined;
    }
    const { input, metadataMissing } = buildExtractionInput(memory, metadata, assetSignedUrl);

    // Stage 6: extract (may throw → retryable).
    const extractStart = now().toISOString();
    const providerResult = await deps.extraction.extract(input);
    const extractEnd = now();

    // Stage 7: validate + repair. Provider output is re-validated defensively;
    // repair (or a synthesised fallback) flags the memory for review.
    const validation = validateExtraction(providerResult.extraction);
    const extraction = validation.extraction!;
    const repaired = validation.repaired;

    await deps.store.recordRun({
      memoryId,
      stage: 'extract',
      attempt,
      status: 'succeeded',
      provider: providerName,
      model: providerResult.model,
      startedAt: extractStart,
      completedAt: extractEnd.toISOString(),
      latencyMs: Date.parse(extractEnd.toISOString()) - Date.parse(extractStart),
      inputUnits: providerResult.usage?.inputUnits,
      outputUnits: providerResult.usage?.outputUnits,
    });

    // Stage 8: store extraction fields.
    await deps.store.saveExtraction(memoryId, buildMemoryUpdatePatch(extraction));

    // Stage 9: replace entities + topics transactionally (idempotent replace).
    await deps.store.replaceEntities(memoryId, buildEntityRows(memoryId, memory.userId, extraction));
    await deps.store.replaceTopics(memoryId, buildTopicRows(memoryId, memory.userId, extraction));

    // Stages 10–11: embedding (skip when the normalized text is unchanged).
    const inputHash = embeddingInputHash(extraction.normalizedText);
    const existingHash = await deps.store.getEmbeddingInputHash(memoryId);
    if (existingHash === inputHash) {
      await deps.store.recordRun({
        memoryId,
        stage: 'embedding',
        attempt,
        status: 'skipped',
        provider: providerName,
        metadata: { reason: 'unchanged_input' },
      });
    } else {
      const embedStart = now().toISOString();
      const embResult = await deps.embedding.embed(extraction.normalizedText);
      const embEnd = now().toISOString();
      await deps.store.upsertEmbedding(
        buildEmbeddingRow(memoryId, memory.userId, embResult.vector, embResult.model, inputHash),
      );
      await deps.store.recordRun({
        memoryId,
        stage: 'embedding',
        attempt,
        status: 'succeeded',
        provider: providerName,
        model: embResult.model,
        startedAt: embedStart,
        completedAt: embEnd,
        latencyMs: Date.parse(embEnd) - Date.parse(embedStart),
        outputUnits: embResult.dimensions,
      });
    }

    // Stage 12: eligible preference evidence (gated by attribution rules).
    const evidenceRows = buildPreferenceEvidence(extraction, {
      memoryId,
      userId: memory.userId,
      sourceType: memory.sourceType as MemorySourceType,
    });
    await deps.store.insertPreferenceEvidence(evidenceRows);

    // Stage 13: apply evidence to beliefs (idempotent RPC). Only when this
    // memory actually contributed evidence.
    if (evidenceRows.length > 0) {
      await deps.store.applyPreferenceEvidence(memory.userId, memoryId);
    }

    // Stage 14: ready | needs_review.
    const review = computeNeedsReview(extraction, {
      repaired,
      metadataMissing,
      sourceIsUrlOnly: isUrlOnlyModality(modality),
    });
    const status: 'ready' | 'needs_review' = review.needsReview ? 'needs_review' : 'ready';
    await deps.store.markReady(memoryId, {
      status,
      needsReview: review.needsReview,
      reviewReasons: review.reasons,
      processedAt: now().toISOString(),
    });

    // Stage 16: record outcome.
    await deps.store.recordRun({
      memoryId,
      stage: 'process',
      attempt,
      status: 'succeeded',
      provider: providerName,
      model: providerResult.model,
      startedAt,
      completedAt: now().toISOString(),
      metadata: { status, reviewReasons: review.reasons },
    });

    return { outcome: status, memoryId, status, reviewReasons: review.reasons, archive: true, attempt };
  } catch (err) {
    return await handleFailure(memoryId, attempt, startedAt, err, deps, now, providerName);
  }
}

async function handleFailure(
  memoryId: string,
  attempt: number,
  startedAt: string,
  err: unknown,
  deps: ProcessMemoryDeps,
  now: () => Date,
  providerName: string,
): Promise<ProcessResult> {
  const terminal = attempt >= deps.maxAttempts;
  const rawMessage = err instanceof Error ? err.message : String(err);
  // User-safe message: do not surface internal provider/DB detail verbatim.
  const userMessage = terminal
    ? 'We could not process this item after several attempts.'
    : 'Processing hit a temporary error and will retry.';

  try {
    await deps.store.markFailure(memoryId, {
      status: terminal ? 'failed' : 'queued',
      failureCode: USER_SAFE_FAILURE_CODE,
      failureMessage: userMessage,
      incrementAttempt: true,
    });
    await deps.store.recordRun({
      memoryId,
      stage: 'process',
      attempt,
      status: 'failed',
      provider: providerName,
      startedAt,
      completedAt: now().toISOString(),
      errorCode: USER_SAFE_FAILURE_CODE,
      // Sanitised internal detail retained in metrics only (not user-facing).
      errorMessage: rawMessage.slice(0, 300),
      metadata: { terminal },
    });
  } catch {
    // If even the failure write fails, surface via the return value; the
    // message is left for redelivery unless terminal.
  }

  return {
    outcome: terminal ? 'failed' : 'retry',
    memoryId,
    status: terminal ? 'failed' : 'queued',
    error: rawMessage,
    archive: terminal,
    attempt,
  };
}
