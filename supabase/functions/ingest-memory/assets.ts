/**
 * Asset-path parsing and ownership checks for the private `memory-assets`
 * bucket. Path convention (brief §6 / state §7.4):
 *
 *   {user_id}/{memory_id}/original.{ext}
 *   {user_id}/{memory_id}/thumbnail.{ext}
 *
 * The pure parsing/ownership logic lives here (unit-testable). The existence
 * check against Storage is dependency-injected via `verifyAssetExists` so the
 * module never imports Deno/supabase APIs.
 */
import { ApiErrorException } from '../_shared/http/errors.ts';

export interface ParsedAssetPath {
  userId: string;
  memoryId: string;
  /** Remaining path after `{userId}/{memoryId}/`, e.g. `original.jpg`. */
  objectName: string;
}

/**
 * Parse and structurally validate an asset path. Returns `null` if the shape
 * is invalid (fewer than 3 segments, empty segments, or path traversal).
 */
export function parseAssetPath(assetPath: string): ParsedAssetPath | null {
  if (typeof assetPath !== 'string' || assetPath.length === 0) return null;
  // Reject absolute paths, traversal, and backslashes outright.
  if (assetPath.startsWith('/') || assetPath.includes('..') || assetPath.includes('\\')) {
    return null;
  }
  const segments = assetPath.split('/');
  if (segments.length < 3) return null;
  if (segments.some((s) => s.length === 0)) return null;

  const [userId, memoryId, ...rest] = segments;
  return { userId, memoryId, objectName: rest.join('/') };
}

/**
 * Assert that `assetPath` is owned by `userId` (first path segment matches).
 * Throws `ASSET_NOT_OWNED` on mismatch and `ASSET_NOT_FOUND` on malformed path.
 * Returns the parsed path on success.
 */
export function assertAssetOwnership(
  assetPath: string,
  userId: string,
): ParsedAssetPath {
  const parsed = parseAssetPath(assetPath);
  if (!parsed) {
    throw new ApiErrorException(
      'INVALID_REQUEST',
      'assetPath is malformed. Expected {userId}/{memoryId}/original.{ext}.',
    );
  }
  if (parsed.userId !== userId) {
    throw new ApiErrorException(
      'ASSET_NOT_OWNED',
      'assetPath does not belong to the authenticated user.',
    );
  }
  return parsed;
}

/** The slice of Supabase Storage we depend on for existence checks. */
export interface StorageObjectChecker {
  /**
   * List objects under `prefix` in the bucket. Returns names found.
   * Modeled on `supabase.storage.from(bucket).list(prefix, { search })`.
   */
  list(
    prefix: string,
    options: { search?: string; limit?: number },
  ): Promise<{ data: Array<{ name: string }> | null; error: unknown | null }>;
}

/**
 * Verify the object referenced by `assetPath` actually exists in the private
 * bucket. Ownership must already be asserted. Throws `ASSET_NOT_FOUND` when the
 * object is missing and `INTERNAL_ERROR` on an unexpected storage error.
 */
export async function verifyAssetExists(
  parsed: ParsedAssetPath,
  storage: StorageObjectChecker,
): Promise<void> {
  const prefix = `${parsed.userId}/${parsed.memoryId}`;
  const filename = parsed.objectName;
  const { data, error } = await storage.list(prefix, {
    search: filename,
    limit: 100,
  });
  if (error) {
    throw new ApiErrorException(
      'INTERNAL_ERROR',
      'Could not verify asset existence.',
    );
  }
  const found = (data ?? []).some((obj) => obj.name === filename);
  if (!found) {
    throw new ApiErrorException(
      'ASSET_NOT_FOUND',
      'The referenced asset was not found in storage.',
    );
  }
}
