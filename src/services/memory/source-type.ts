/**
 * Client-side source-type detection. This is a best-effort hint only — the
 * backend re-derives and canonicalizes authoritatively (brief §7/§8). Kept pure
 * for unit testing.
 */

import type { MemorySourceType } from '@shared/contracts';

const INSTAGRAM_HOSTS = ['instagram.com', 'instagr.am'];
const YOUTUBE_HOSTS = ['youtube.com', 'youtu.be', 'm.youtube.com', 'music.youtube.com'];

function hostname(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Detects the source type of a URL (instagram / youtube / generic web). */
export function detectUrlSourceType(url: string): MemorySourceType {
  const host = hostname(url);
  if (!host) return 'unknown';
  if (INSTAGRAM_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return 'instagram';
  if (YOUTUBE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return 'youtube';
  return 'web_url';
}

/**
 * Detects the source type for an uploaded asset from its mime type.
 * Screenshots cannot be reliably distinguished from photos client-side, so
 * still images map to `image`; the extractor refines to screenshot/photo.
 */
export function detectAssetSourceType(mimeType?: string): MemorySourceType {
  if (!mimeType) return 'file';
  const m = mimeType.toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  return 'file';
}

/** True when a string looks like an http(s) URL. */
export function looksLikeUrl(value: string): boolean {
  const host = hostname(value.trim());
  if (!host) return false;
  const scheme = value.trim().slice(0, value.trim().indexOf(':')).toLowerCase();
  return scheme === 'http' || scheme === 'https';
}
