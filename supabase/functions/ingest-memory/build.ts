/**
 * Pure assembly helpers: resolve the source type, build the DB insert row, and
 * build the queue message. No Deno-only APIs — unit-testable in vitest.
 */
import {
  type CreateMemoryRequest,
  type MemorySourceType,
  type MemoryProcessingMessage,
} from '../_shared/contracts/index.ts';
import { ApiErrorException } from '../_shared/http/errors.ts';
import { canonicalizeUrl, detectUrlSourceType } from './url.ts';
import { computeContentHash } from './hash.ts';

export interface ResolvedSource {
  sourceType: MemorySourceType;
  canonicalUrl: string | null;
}

/**
 * Determine the effective source type and canonical URL.
 * - When a `sourceUrl` is present it is authoritative: the type is detected
 *   from the URL (instagram/youtube/web_url) and the URL is canonicalized
 *   WITHOUT fetching. A non-http(s) URL is rejected as `UNSUPPORTED_SOURCE`.
 * - Otherwise the client-declared `sourceType` (text/image/…) is kept.
 */
export function resolveSource(request: CreateMemoryRequest): ResolvedSource {
  if (request.sourceUrl && request.sourceUrl.trim().length > 0) {
    const detected = detectUrlSourceType(request.sourceUrl);
    if (!detected) {
      throw new ApiErrorException(
        'UNSUPPORTED_SOURCE',
        'sourceUrl must be a valid http(s) URL.',
      );
    }
    return { sourceType: detected, canonicalUrl: canonicalizeUrl(request.sourceUrl) };
  }
  return { sourceType: request.sourceType, canonicalUrl: null };
}

/** Row shaped for insertion into `public.memories`. */
export interface MemoryInsertRow {
  id: string;
  user_id: string;
  source_type: MemorySourceType;
  source_channel: string;
  source_url: string | null;
  canonical_url: string | null;
  raw_text: string | null;
  asset_path: string | null;
  mime_type: string | null;
  original_filename: string | null;
  content_hash: string;
  idempotency_key: string;
  status: 'queued';
  capture_context: Record<string, unknown>;
  client_created_at: string | null;
}

export interface BuildRowInput {
  request: CreateMemoryRequest;
  userId: string;
  memoryId: string;
  resolved: ResolvedSource;
}

export function buildMemoryInsertRow(input: BuildRowInput): MemoryInsertRow {
  const { request, userId, memoryId, resolved } = input;
  const contentHash = computeContentHash({
    sourceType: resolved.sourceType,
    canonicalUrl: resolved.canonicalUrl,
    sourceUrl: request.sourceUrl ?? null,
    rawText: request.rawText ?? null,
    assetPath: request.assetPath ?? null,
  });

  return {
    id: memoryId,
    user_id: userId,
    source_type: resolved.sourceType,
    source_channel: request.sourceChannel,
    source_url: request.sourceUrl ?? null,
    canonical_url: resolved.canonicalUrl,
    raw_text: request.rawText ?? null,
    asset_path: request.assetPath ?? null,
    mime_type: request.mimeType ?? null,
    original_filename: request.originalFilename ?? null,
    content_hash: contentHash,
    idempotency_key: request.idempotencyKey,
    status: 'queued',
    capture_context: (request.captureContext ?? {}) as Record<string, unknown>,
    client_created_at: request.clientCreatedAt ?? null,
  };
}

/** Build the durable queue message (contract `MemoryProcessingMessage`). */
export function buildProcessingMessage(
  memoryId: string,
  userId: string,
  attempt = 1,
  now: Date = new Date(),
): MemoryProcessingMessage {
  return {
    schemaVersion: '1.0',
    memoryId,
    userId,
    attempt,
    enqueuedAt: now.toISOString(),
  };
}
