/**
 * SavedItem — the primary product concept. A saved item IS the original shared
 * content (image, URL, text, document, video, location). It never carries an
 * AI-processing status; AI output lives in separate annotation records
 * (`src/types/annotation.ts`) that surround — never replace — the original.
 */

export type SavedItemSourceType =
  | 'image'
  | 'video'
  | 'url'
  | 'document'
  | 'text'
  | 'location';

export interface SavedItem {
  id: string;
  userId: string;

  sourceType: SavedItemSourceType;

  /** Storage path of the original uploaded asset (private bucket). */
  originalAssetPath?: string;
  /** Original shared URL (webpage, Reel, map link…). Preserved verbatim. */
  originalUrl?: string;
  /** Original shared text, line breaks preserved. */
  originalSharedText?: string;
  /** Storage path or remote URL of the original thumbnail/preview. */
  originalThumbnailPath?: string;

  sourceApp?: string;
  originalFilename?: string;
  mimeType?: string;

  userNote?: string;

  savedAt: string;
  capturedAt?: string;

  contentHash?: string;
}

/** Input to the share-ingestion boundary (`saveSharedItem`). */
export interface SharedItemInput {
  sourceType: SavedItemSourceType;

  /** Local file URI from a share extension or picker; uploaded as-is. */
  localAssetUri?: string;
  originalUrl?: string;
  sharedText?: string;

  sourceApp?: string;
  originalFilename?: string;
  mimeType?: string;

  userNote?: string;
  /** Manual target collection chosen at share time. */
  selectedCollectionId?: string;
  capturedAt?: string;
}

/** Snake_case DB row shape for `public.saved_items`. */
export interface SavedItemRow {
  id: string;
  user_id: string;
  source_type: SavedItemSourceType;
  original_asset_path: string | null;
  original_url: string | null;
  original_shared_text: string | null;
  original_thumbnail_path: string | null;
  source_app: string | null;
  original_filename: string | null;
  mime_type: string | null;
  user_note: string | null;
  captured_at: string | null;
  saved_at: string;
  content_hash: string | null;
}
