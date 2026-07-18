/**
 * SavedItem data access. Components never talk to Supabase directly —
 * they call hooks, hooks call this service.
 */

import { supabase, requireUserId } from '@/services/supabase';
import type { SavedItem, SavedItemRow } from '@/types/saved-item';

const SAVED_ITEM_COLUMNS =
  'id, user_id, source_type, original_asset_path, original_url, original_shared_text, ' +
  'original_thumbnail_path, source_app, original_filename, mime_type, user_note, ' +
  'captured_at, saved_at, content_hash';

export const SAVED_ITEM_ASSETS_BUCKET = 'saved-item-assets';

/** Maps a snake_case DB row to the SavedItem domain type (pure). */
export function mapSavedItemRow(row: SavedItemRow): SavedItem {
  return {
    id: row.id,
    userId: row.user_id,
    sourceType: row.source_type,
    originalAssetPath: row.original_asset_path ?? undefined,
    originalUrl: row.original_url ?? undefined,
    originalSharedText: row.original_shared_text ?? undefined,
    originalThumbnailPath: row.original_thumbnail_path ?? undefined,
    sourceApp: row.source_app ?? undefined,
    originalFilename: row.original_filename ?? undefined,
    mimeType: row.mime_type ?? undefined,
    userNote: row.user_note ?? undefined,
    capturedAt: row.captured_at ?? undefined,
    savedAt: row.saved_at,
    contentHash: row.content_hash ?? undefined,
  };
}

export async function listSavedItems(): Promise<SavedItem[]> {
  const { data, error } = await supabase
    .from('saved_items')
    .select(SAVED_ITEM_COLUMNS)
    .order('saved_at', { ascending: false });
  if (error) throw new Error(`Failed to load saved items: ${error.message}`);
  return ((data ?? []) as unknown as SavedItemRow[]).map(mapSavedItemRow);
}

export async function getSavedItem(id: string): Promise<SavedItem | null> {
  const { data, error } = await supabase
    .from('saved_items')
    .select(SAVED_ITEM_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load saved item: ${error.message}`);
  return data ? mapSavedItemRow(data as unknown as SavedItemRow) : null;
}

/**
 * Deletes the original saved item. Derived annotations, content units, claims,
 * memberships, exclusions, corrections, and enrichment jobs cascade in the DB.
 */
export async function deleteSavedItem(id: string): Promise<void> {
  const { error } = await supabase.from('saved_items').delete().eq('id', id);
  if (error) throw new Error(`Failed to delete saved item: ${error.message}`);
}

/** The user note is the only user-editable field on a saved item. */
export async function updateUserNote(id: string, userNote: string): Promise<void> {
  const { error } = await supabase
    .from('saved_items')
    .update({ user_note: userNote })
    .eq('id', id);
  if (error) throw new Error(`Failed to update note: ${error.message}`);
}

/**
 * Resolves a displayable URL for an item's stored asset/thumbnail path.
 * Paths that are already remote URLs (demo data, web previews) pass through.
 */
export async function resolveAssetUrl(path: string | undefined): Promise<string | undefined> {
  if (!path) return undefined;
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const { data, error } = await supabase.storage
    .from(SAVED_ITEM_ASSETS_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) return undefined;
  return data.signedUrl;
}

/** Uploads a binary original into the private bucket at a user-scoped path. */
export async function uploadOriginalAsset(
  itemId: string,
  body: ArrayBuffer,
  options: { mimeType?: string; extension: string },
): Promise<string> {
  const userId = await requireUserId();
  const path = `${userId}/${itemId}/original.${options.extension}`;
  const { error } = await supabase.storage
    .from(SAVED_ITEM_ASSETS_BUCKET)
    .upload(path, body, { contentType: options.mimeType, upsert: true });
  if (error) throw new Error(`Failed to upload original asset: ${error.message}`);
  return path;
}
