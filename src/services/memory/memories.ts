/**
 * Memory service methods (brief §11 "Required service methods"). Real backend
 * wiring only — no mocked production paths.
 */

import {
  MEMORY_ASSETS_BUCKET,
  type CreateMemoryRequest,
  type CreateMemoryResponse,
  type MemoryCardDTO,
  type MemorySourceType,
  type SearchMemoriesRequest,
  type SearchMemoriesResponse,
  type SubmitFeedbackRequest,
} from '@shared/contracts';

import { supabase, requireUserId } from '@/services/supabase';
import type { MemoryRow } from '@/types/database';
import { invokeEdgeFunction } from './client';
import { recordAnalyticsEvent } from './analytics';
import { buildRecordFeedbackArgs } from './feedback';
import {
  buildAssetPath,
  buildIdempotencyKey,
  extensionForAsset,
  generateUuid,
} from './ids';
import { detectAssetSourceType, detectUrlSourceType } from './source-type';
import { memoryRowToCardDTO, optimisticCardDTO } from './transforms';
import { readLocalFileAsArrayBuffer } from './upload';
import type {
  CreateMemoryResult,
  CreateTextMemoryInput,
  CreateUrlMemoryInput,
  ListMemoriesOptions,
  UploadAssetInput,
} from './types';

const INGEST_FN = 'ingest-memory';
const SEARCH_FN = 'search-memories';

async function ingest(request: CreateMemoryRequest): Promise<CreateMemoryResponse> {
  return invokeEdgeFunction<CreateMemoryResponse>(INGEST_FN, request);
}

/** Creates a plain-text memory. Returns the id and an optimistic card. */
export async function createTextMemory(
  input: CreateTextMemoryInput,
): Promise<CreateMemoryResult> {
  const memoryId = generateUuid();
  const nowIso = new Date().toISOString();
  await recordAnalyticsEvent('memory_ingest_started', { memoryId, sourceType: 'text' });

  const request: CreateMemoryRequest = {
    memoryId,
    sourceType: 'text',
    sourceChannel: input.sourceChannel ?? 'manual_entry',
    rawText: input.text,
    captureContext: input.captureContext,
    clientCreatedAt: nowIso,
    idempotencyKey: buildIdempotencyKey(memoryId, input.idempotencyKey),
  };

  try {
    const res = await ingest(request);
    await recordAnalyticsEvent('memory_ingest_succeeded', { memoryId: res.memoryId });
    return {
      memoryId: res.memoryId,
      duplicateOfMemoryId: res.duplicateOfMemoryId,
      card: optimisticCardDTO({
        id: res.memoryId,
        status: res.status,
        sourceType: 'text',
        title: input.text.slice(0, 80),
        summary: input.text.slice(0, 160),
        capturedAt: nowIso,
      }),
    };
  } catch (err) {
    await recordAnalyticsEvent('memory_ingest_failed', {
      memoryId,
      error: (err as Error).message,
    });
    throw err;
  }
}

/** Creates a memory from a URL (web / instagram / youtube). */
export async function createUrlMemory(
  input: CreateUrlMemoryInput,
): Promise<CreateMemoryResult> {
  const memoryId = generateUuid();
  const nowIso = new Date().toISOString();
  const sourceType: MemorySourceType = detectUrlSourceType(input.url);
  await recordAnalyticsEvent('memory_ingest_started', { memoryId, sourceType });

  const request: CreateMemoryRequest = {
    memoryId,
    sourceType,
    sourceChannel: input.sourceChannel ?? 'manual_entry',
    sourceUrl: input.url,
    captureContext: input.captureContext,
    clientCreatedAt: nowIso,
    idempotencyKey: buildIdempotencyKey(memoryId, input.idempotencyKey),
  };

  try {
    const res = await ingest(request);
    await recordAnalyticsEvent('memory_ingest_succeeded', { memoryId: res.memoryId });
    return {
      memoryId: res.memoryId,
      duplicateOfMemoryId: res.duplicateOfMemoryId,
      card: optimisticCardDTO({
        id: res.memoryId,
        status: res.status,
        sourceType,
        sourceUrl: input.url,
        capturedAt: nowIso,
      }),
    };
  } catch (err) {
    await recordAnalyticsEvent('memory_ingest_failed', {
      memoryId,
      error: (err as Error).message,
    });
    throw err;
  }
}

/**
 * Uploads a binary asset to the private bucket then ingests it (brief §7):
 *   generate id → upload {userId}/{memoryId}/original.ext → ingest-memory →
 *   return optimistic processing card.
 */
export async function uploadAssetAndCreateMemory(
  input: UploadAssetInput,
): Promise<CreateMemoryResult> {
  const userId = await requireUserId();
  const memoryId = generateUuid();
  const nowIso = new Date().toISOString();
  const sourceType = detectAssetSourceType(input.mimeType);
  const ext = extensionForAsset(input.mimeType, input.originalFilename);
  const assetPath = buildAssetPath(userId, memoryId, ext);

  // Optimistic `uploading` card emitted BEFORE the storage upload starts, so
  // the UI shows a card immediately (M-5). Same id as the queued card below,
  // so the screen's upsert replaces it once ingest returns.
  input.onOptimisticCard?.(
    optimisticCardDTO({
      id: memoryId,
      status: 'received',
      sourceType,
      title: input.originalFilename ?? 'Upload',
      capturedAt: nowIso,
    }),
  );

  await recordAnalyticsEvent('memory_ingest_started', { memoryId, sourceType });

  try {
    const arrayBuffer = await readLocalFileAsArrayBuffer(input.fileUri);
    const { error: uploadError } = await supabase.storage
      .from(MEMORY_ASSETS_BUCKET)
      .upload(assetPath, arrayBuffer, {
        contentType: input.mimeType ?? 'application/octet-stream',
        upsert: false,
      });
    if (uploadError) {
      throw new Error(`ASSET_UPLOAD_FAILED: ${uploadError.message}`);
    }

    const request: CreateMemoryRequest = {
      memoryId,
      sourceType,
      sourceChannel: input.sourceChannel ?? 'app_upload',
      assetPath,
      mimeType: input.mimeType,
      originalFilename: input.originalFilename,
      captureContext: input.captureContext,
      clientCreatedAt: nowIso,
      idempotencyKey: buildIdempotencyKey(memoryId, input.idempotencyKey),
    };

    const res = await ingest(request);
    await recordAnalyticsEvent('memory_ingest_succeeded', { memoryId: res.memoryId });
    return {
      memoryId: res.memoryId,
      duplicateOfMemoryId: res.duplicateOfMemoryId,
      card: optimisticCardDTO({
        id: res.memoryId,
        status: res.status,
        sourceType,
        title: input.originalFilename ?? 'Upload',
        capturedAt: nowIso,
      }),
    };
  } catch (err) {
    await recordAnalyticsEvent('memory_ingest_failed', {
      memoryId,
      error: (err as Error).message,
    });
    throw err;
  }
}

/** Fetches a single memory row and maps it to a card DTO. Returns null if absent. */
export async function getMemory(memoryId: string): Promise<MemoryCardDTO | null> {
  const { data, error } = await supabase
    .from('memories')
    .select('*')
    .eq('id', memoryId)
    .maybeSingle<MemoryRow>();
  if (error) throw new Error(`getMemory failed: ${error.message}`);
  if (!data) return null;
  return memoryRowToCardDTO(data);
}

/** Lists the current user's memories, newest first (RLS scopes to the user). */
export async function listMemories(
  options: ListMemoriesOptions = {},
): Promise<MemoryCardDTO[]> {
  const limit = Math.min(options.limit ?? 30, 100);
  let query = supabase
    .from('memories')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (options.createdBefore) {
    query = query.lt('created_at', options.createdBefore);
  }
  const { data, error } = await query.returns<MemoryRow[]>();
  if (error) throw new Error(`listMemories failed: ${error.message}`);
  return (data ?? []).map((row) => memoryRowToCardDTO(row));
}

/** Runs a hybrid search via the search-memories Edge Function. */
export async function searchMemories(
  request: SearchMemoriesRequest,
): Promise<SearchMemoriesResponse> {
  await recordAnalyticsEvent('memory_search_submitted', {
    queryLength: request.query.length,
    hasFilters: request.filters != null,
  });
  return invokeEdgeFunction<SearchMemoriesResponse>(SEARCH_FN, request);
}

/**
 * Submits user feedback via the `record_feedback` RPC (brief §11 / migration
 * `record_feedback`). The RPC forces the user scope for authenticated callers,
 * applies the deterministic belief side effects, and de-duplicates replays on
 * `p_idempotency_key` — so the key must go in that argument, not the payload.
 * `p_user_id` has no SQL default, so the current user id is passed explicitly.
 */
export async function submitMemoryFeedback(
  input: SubmitFeedbackRequest,
): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase.rpc(
    'record_feedback',
    buildRecordFeedbackArgs(userId, input),
  );
  if (error) throw new Error(`submitMemoryFeedback failed: ${error.message}`);
  await recordAnalyticsEvent('memory_feedback_submitted', {
    memoryId: input.memoryId,
    eventType: input.eventType,
  });
}
