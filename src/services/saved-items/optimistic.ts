/**
 * Pure ingestion helpers (no react-native / supabase imports) so the share
 * boundary is unit-testable.
 */

import type { SavedItem, SharedItemInput } from '@/types/saved-item';

/**
 * Builds the optimistic SavedItem the UI inserts BEFORE any network call, so
 * the original content appears instantly. Carries no processing status —
 * SavedItem has none.
 */
export function buildOptimisticSavedItem(
  input: SharedItemInput,
  id: string,
  userId: string,
  nowIso: string = new Date().toISOString(),
): SavedItem {
  return {
    id,
    userId,
    sourceType: input.sourceType,
    originalAssetPath: input.localAssetUri,
    originalUrl: input.originalUrl,
    originalSharedText: input.sharedText,
    originalThumbnailPath: input.localAssetUri,
    sourceApp: input.sourceApp,
    originalFilename: input.originalFilename,
    mimeType: input.mimeType,
    userNote: input.userNote,
    capturedAt: input.capturedAt,
    savedAt: nowIso,
  };
}

/** djb2 — stable, dependency-free content hash for dedupe hints. */
export function hashContent(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return `djb2:${(hash >>> 0).toString(16)}`;
}
