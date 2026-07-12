/**
 * Source-metadata extraction for web / YouTube / Instagram URLs (brief §8).
 *
 * HTML/OpenGraph parsing and YouTube-ID extraction are pure and unit-tested.
 * Network access goes through the SSRF-hardened `safeFetch`, whose deps are
 * injected — so this module has no Deno/Node-only calls.
 */

import { safeFetch, type SafeFetchDeps } from './ssrf.ts';

export interface SourceMetadata {
  available: boolean;
  title?: string;
  description?: string;
  siteName?: string;
  imageUrl?: string;
  author?: string;
  canonicalUrl?: string;
  /** Best-effort readable text extracted from the page body. */
  readableText?: string;
  provider?: 'web' | 'youtube' | 'instagram';
  raw?: Record<string, unknown>;
}

export interface MetadataFetchConfig {
  timeoutMs: number;
  maxBytes: number;
  maxRedirects?: number;
}

// ---------------------------------------------------------------------------
// Pure parsers
// ---------------------------------------------------------------------------

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ');
}

function metaContent(html: string, matcher: RegExp): string | undefined {
  const m = html.match(matcher);
  return m ? decodeEntities(m[1]).trim() : undefined;
}

/** Parse OpenGraph / standard meta tags and <title> from an HTML document. */
export function parseHtmlMetadata(html: string): SourceMetadata {
  const og = (prop: string) =>
    metaContent(
      html,
      new RegExp(
        `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`,
        'i',
      ),
    ) ??
    metaContent(
      html,
      new RegExp(
        `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`,
        'i',
      ),
    );

  const title =
    og('og:title') ??
    metaContent(html, /<title[^>]*>([^<]*)<\/title>/i);
  const description = og('og:description') ?? og('description');
  const siteName = og('og:site_name');
  const imageUrl = og('og:image') ?? og('twitter:image');
  const canonicalUrl = metaContent(
    html,
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i,
  );

  // Cheap readable-text extraction: strip scripts/styles/tags, collapse space.
  const readableText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);

  return {
    available: Boolean(title || description || imageUrl),
    title,
    description,
    siteName,
    imageUrl,
    canonicalUrl,
    readableText: readableText || undefined,
    provider: 'web',
  };
}

/** Extract a YouTube video ID from the common URL shapes. */
export function extractYouTubeId(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0];
    return id || null;
  }
  if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
    const v = url.searchParams.get('v');
    if (v) return v;
    const m = url.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/);
    if (m) return m[1];
  }
  return null;
}

export function isYouTubeUrl(rawUrl: string): boolean {
  return extractYouTubeId(rawUrl) !== null;
}

export function isInstagramUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./, '').toLowerCase();
    return host === 'instagram.com' || host.endsWith('.instagram.com');
  } catch {
    return false;
  }
}

/** Parse a YouTube oEmbed JSON payload into metadata. */
export function parseYouTubeOembed(json: unknown): SourceMetadata {
  const o = (json ?? {}) as Record<string, unknown>;
  const title = typeof o.title === 'string' ? o.title : undefined;
  return {
    available: Boolean(title),
    title,
    author: typeof o.author_name === 'string' ? o.author_name : undefined,
    siteName: 'YouTube',
    imageUrl: typeof o.thumbnail_url === 'string' ? o.thumbnail_url : undefined,
    provider: 'youtube',
    raw: o,
  };
}

// ---------------------------------------------------------------------------
// Network-backed fetchers (deps injected)
// ---------------------------------------------------------------------------

/** Fetch generic web-page metadata via OpenGraph tags. */
export async function fetchWebMetadata(
  rawUrl: string,
  deps: SafeFetchDeps,
  config: MetadataFetchConfig,
): Promise<SourceMetadata> {
  try {
    const res = await safeFetch(rawUrl, deps, {
      timeoutMs: config.timeoutMs,
      maxBytes: config.maxBytes,
      maxRedirects: config.maxRedirects ?? 3,
    });
    const meta = parseHtmlMetadata(res.body);
    meta.canonicalUrl = meta.canonicalUrl ?? res.finalUrl;
    return meta;
  } catch {
    return { available: false, provider: 'web' };
  }
}

/** Fetch YouTube metadata via the public, keyless oEmbed endpoint. */
export async function fetchYouTubeMetadata(
  rawUrl: string,
  deps: SafeFetchDeps,
  config: MetadataFetchConfig,
): Promise<SourceMetadata> {
  const oembed = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(rawUrl)}`;
  try {
    const res = await safeFetch(oembed, deps, {
      timeoutMs: config.timeoutMs,
      maxBytes: config.maxBytes,
      maxRedirects: config.maxRedirects ?? 3,
      allowedContentTypes: ['application/json', 'text/javascript', 'application/javascript'],
    });
    return parseYouTubeOembed(JSON.parse(res.body));
  } catch {
    return { available: false, provider: 'youtube' };
  }
}

/** Best-effort Instagram metadata (public OG tags only; often unavailable). */
export async function fetchInstagramMetadata(
  rawUrl: string,
  deps: SafeFetchDeps,
  config: MetadataFetchConfig,
): Promise<SourceMetadata> {
  const meta = await fetchWebMetadata(rawUrl, deps, config);
  meta.provider = 'instagram';
  meta.siteName = meta.siteName ?? 'Instagram';
  return meta;
}
