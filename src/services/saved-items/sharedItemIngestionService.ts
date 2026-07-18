/**
 * Share-ingestion boundary. The native iOS share extension will call
 * `saveSharedItem` later; today the in-app "Add item" flows call it.
 *
 * Contract: the original content is stored and the SavedItem row + backend
 * enrichment job are created ATOMICALLY (save_shared_item RPC), then the item
 * is returned immediately. Nothing here waits on OCR, embeddings, geocoding,
 * or any AI step — saving and understanding are separate.
 */

import { extensionForAsset, generateUuid } from '@/services/memory/ids';
import { readLocalFileAsArrayBuffer } from '@/services/memory/upload';
import { hashContent } from '@/services/saved-items/optimistic';
import { mapSavedItemRow, uploadOriginalAsset } from '@/services/saved-items/savedItemsService';
import { supabase, requireUserId } from '@/services/supabase';
import type { SavedItem, SavedItemRow, SharedItemInput } from '@/types/saved-item';

export { buildOptimisticSavedItem, hashContent } from '@/services/saved-items/optimistic';

export async function saveSharedItem(input: SharedItemInput): Promise<SavedItem> {
  await requireUserId();
  const id = generateUuid();

  // 1. Store the original source first (item must exist even if AI never runs).
  let assetPath: string | undefined;
  let thumbnailPath: string | undefined;
  if (input.localAssetUri) {
    const body = await readLocalFileAsArrayBuffer(input.localAssetUri);
    const ext = extensionForAsset(input.mimeType, input.originalFilename);
    assetPath = await uploadOriginalAsset(id, body, {
      mimeType: input.mimeType,
      extension: ext,
    });
    if (input.sourceType === 'image') thumbnailPath = assetPath;
  }

  const hashSource = input.originalUrl ?? input.sharedText ?? assetPath;
  const contentHash = hashSource ? hashContent(hashSource) : undefined;

  // 2. Atomically insert the SavedItem + backend enrichment job (+ manual
  //    collection membership when one was selected at share time).
  const { data, error } = await supabase.rpc('save_shared_item', {
    p_id: id,
    p_source_type: input.sourceType,
    p_original_asset_path: assetPath ?? null,
    p_original_url: input.originalUrl ?? null,
    p_original_shared_text: input.sharedText ?? null,
    p_original_thumbnail_path: thumbnailPath ?? null,
    p_source_app: input.sourceApp ?? null,
    p_original_filename: input.originalFilename ?? null,
    p_mime_type: input.mimeType ?? null,
    p_user_note: input.userNote ?? null,
    p_captured_at: input.capturedAt ?? null,
    p_content_hash: contentHash ?? null,
    p_collection_id: input.selectedCollectionId ?? null,
  });
  if (error) throw new Error(`Failed to save shared item: ${error.message}`);

  // 3. Return the saved original immediately — enrichment runs in background.
  return mapSavedItemRow(data as unknown as SavedItemRow);
}
