/**
 * URL canonicalization and source-type detection. PURE logic.
 *
 * IMPORTANT (brief §7.5, §12 SSRF): canonicalization here NEVER fetches the
 * URL. It only parses and normalizes the string. Metadata fetching happens
 * later in `process-memory` with SSRF protections. Uses the WHATWG `URL`
 * (available in Deno and Node/vitest) — no Deno-only APIs.
 */
import type { MemorySourceType } from '../_shared/contracts/index.ts';

/** Query params that carry no addressing meaning (tracking / share noise). */
const TRACKING_PARAMS = new Set([
  'gclid',
  'fbclid',
  'igshid',
  'igsh',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'ref_url',
  'source',
  'mkt_tok',
  'yclid',
  'dclid',
  '_hsenc',
  '_hsmi',
  'vero_id',
  'oly_anon_id',
  'oly_enc_id',
]);

function isTrackingParam(key: string): boolean {
  const k = key.toLowerCase();
  return k.startsWith('utm_') || TRACKING_PARAMS.has(k);
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);

const INSTAGRAM_HOSTS = new Set([
  'instagram.com',
  'www.instagram.com',
  'm.instagram.com',
  'instagr.am',
]);

/** Strip a single leading `www.` for host comparison purposes. */
function bareHost(host: string): string {
  return host.replace(/^www\./, '');
}

/**
 * Detect a URL-backed source type. Returns one of the URL source types the
 * brief calls out; anything valid that isn't a recognized platform is a
 * generic `web_url`. Returns `null` when the string is not a usable http(s)
 * URL (caller decides how to treat that).
 */
export function detectUrlSourceType(
  rawUrl: string,
): Extract<MemorySourceType, 'instagram' | 'youtube' | 'web_url'> | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const host = url.hostname.toLowerCase();
  if (YOUTUBE_HOSTS.has(host)) return 'youtube';
  if (INSTAGRAM_HOSTS.has(host)) return 'instagram';
  return 'web_url';
}

function canonicalizeYouTube(url: URL): string {
  const host = url.hostname.toLowerCase();
  let videoId: string | null = null;

  if (host === 'youtu.be') {
    videoId = url.pathname.split('/').filter(Boolean)[0] ?? null;
  } else {
    const segments = url.pathname.split('/').filter(Boolean);
    if (segments[0] === 'watch') {
      videoId = url.searchParams.get('v');
    } else if (
      segments.length >= 2 &&
      ['shorts', 'embed', 'live', 'v'].includes(segments[0])
    ) {
      videoId = segments[1];
    }
  }

  if (videoId && /^[A-Za-z0-9_-]{6,}$/.test(videoId)) {
    return `https://www.youtube.com/watch?v=${videoId}`;
  }
  // Fallback: not a recognizable video URL (channel/playlist/etc.) — canonicalize generically.
  return canonicalizeGeneric(url);
}

function canonicalizeInstagram(url: URL): string {
  const segments = url.pathname.split('/').filter(Boolean);
  const typeMap: Record<string, string> = {
    p: 'p',
    reel: 'reel',
    reels: 'reel',
    tv: 'tv',
  };
  if (segments.length >= 2 && typeMap[segments[0]]) {
    const kind = typeMap[segments[0]];
    const shortcode = segments[1];
    return `https://www.instagram.com/${kind}/${shortcode}/`;
  }
  if (segments.length === 1) {
    // Profile URL.
    return `https://www.instagram.com/${segments[0]}/`;
  }
  return canonicalizeGeneric(url);
}

function canonicalizeGeneric(url: URL): string {
  const out = new URL(url.toString());
  out.protocol = url.protocol.toLowerCase();
  out.hostname = url.hostname.toLowerCase();
  out.hash = '';

  // Drop default ports.
  if (
    (out.protocol === 'http:' && out.port === '80') ||
    (out.protocol === 'https:' && out.port === '443')
  ) {
    out.port = '';
  }

  // Remove tracking params, then sort the rest for a stable canonical form.
  const kept: Array<[string, string]> = [];
  for (const [key, value] of out.searchParams.entries()) {
    if (!isTrackingParam(key)) kept.push([key, value]);
  }
  kept.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const search = new URLSearchParams();
  for (const [key, value] of kept) search.append(key, value);
  out.search = search.toString();

  // Normalize a trailing slash on non-root paths.
  if (out.pathname.length > 1 && out.pathname.endsWith('/')) {
    out.pathname = out.pathname.replace(/\/+$/, '');
  }

  return out.toString();
}

/**
 * Canonicalize a URL string WITHOUT fetching it. Platform-aware for YouTube
 * and Instagram; generic normalization otherwise. Returns `null` if the input
 * is not a usable http(s) URL.
 */
export function canonicalizeUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;

  const host = url.hostname.toLowerCase();
  if (YOUTUBE_HOSTS.has(host)) return canonicalizeYouTube(url);
  if (INSTAGRAM_HOSTS.has(host)) return canonicalizeInstagram(url);
  return canonicalizeGeneric(url);
}

export { bareHost };
