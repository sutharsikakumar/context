/**
 * Upload-source mapping: converts everything a user can hand us — a pasted
 * link, photos/screenshots from the media library, arbitrary files from the
 * document picker, or typed text — into the single `SharedItemInput` shape the
 * share-ingestion boundary (`saveSharedItem`) already accepts.
 *
 * Pure functions only (no Expo imports) so the whole mapping layer is
 * unit-testable; the pickers themselves are invoked from the Add-item modal.
 */

import type { SharedItemInput, SavedItemSourceType } from '@/types/saved-item';

/** Media asset shape shared by expo-image-picker results (SDK 57). */
export interface PickedMediaAsset {
  uri: string;
  type?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
}

/** Document asset shape from expo-document-picker results (SDK 57). */
export interface PickedDocumentAsset {
  uri: string;
  name?: string | null;
  mimeType?: string | null;
}

/** iOS/Android screenshot filenames are recognisable; used only for `sourceApp`. */
export function isLikelyScreenshot(fileName: string | null | undefined): boolean {
  if (!fileName) return false;
  return /screen[\s_-]?shot|screencap/i.test(fileName);
}

/**
 * Accepts what people actually type ("example.com/post") as well as full URLs.
 * Returns the normalized URL, or null when the text can't be a link at all.
 */
export function normalizeLink(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // A hostname must contain a dot ("example.com") or be localhost.
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function sharedItemInputFromLink(rawUrl: string, userNote?: string): SharedItemInput | null {
  const originalUrl = normalizeLink(rawUrl);
  if (!originalUrl) return null;
  return {
    sourceType: 'url',
    originalUrl,
    userNote: userNote?.trim() || undefined,
  };
}

export function sharedItemInputFromText(text: string, userNote?: string): SharedItemInput | null {
  // Preserve inner line breaks verbatim; only fully-blank input is rejected.
  if (!text.trim()) return null;
  return {
    sourceType: 'text',
    sharedText: text,
    userNote: userNote?.trim() || undefined,
  };
}

export function sharedItemInputFromPickedMedia(asset: PickedMediaAsset): SharedItemInput {
  return {
    sourceType: asset.type === 'video' ? 'video' : 'image',
    localAssetUri: asset.uri,
    mimeType: asset.mimeType ?? undefined,
    originalFilename: asset.fileName ?? undefined,
    sourceApp: isLikelyScreenshot(asset.fileName) ? 'Screenshots' : 'Photos',
  };
}

/** Files picked from the document picker keep their true type when it's media. */
export function sourceTypeForMime(mimeType: string | null | undefined): SavedItemSourceType {
  if (mimeType?.startsWith('image/')) return 'image';
  if (mimeType?.startsWith('video/')) return 'video';
  return 'document';
}

export function sharedItemInputFromPickedDocument(asset: PickedDocumentAsset): SharedItemInput {
  return {
    sourceType: sourceTypeForMime(asset.mimeType),
    localAssetUri: asset.uri,
    mimeType: asset.mimeType ?? undefined,
    originalFilename: asset.name ?? undefined,
    sourceApp: 'Files',
  };
}
