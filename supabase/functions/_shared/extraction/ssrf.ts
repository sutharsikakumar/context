/**
 * SSRF-hardened URL fetching (brief §12).
 *
 * Guards:
 *  - scheme allowlist (http/https only)
 *  - private / loopback / link-local / reserved IP blocking, applied to both
 *    literal-IP hosts and DNS-resolved addresses, re-checked after every redirect
 *  - bounded redirects
 *  - request timeout
 *  - maximum response size
 *  - content-type verification
 *
 * The IP classification is pure and heavily unit-tested. Network dependencies
 * (`fetch`, DNS resolution) are injected so the module has no Deno/Node-only
 * calls and is testable under vitest with fakes.
 */

export const ALLOWED_SCHEMES = ['http:', 'https:'] as const;

export const DEFAULT_ALLOWED_CONTENT_TYPES = [
  'text/html',
  'application/xhtml+xml',
  'text/plain',
  'application/json',
  'application/ld+json',
  'text/xml',
  'application/xml',
] as const;

export interface SafeFetchDeps {
  /** Resolve a hostname to one or more IP strings (IPv4/IPv6). */
  resolveHost(hostname: string): Promise<string[]>;
  /** Underlying fetch implementation (default global fetch when omitted). */
  fetchImpl?: typeof fetch;
}

export interface SafeFetchOptions {
  timeoutMs: number;
  maxBytes: number;
  maxRedirects?: number;
  allowedContentTypes?: readonly string[];
  headers?: Record<string, string>;
}

export interface SafeFetchResult {
  status: number;
  finalUrl: string;
  contentType: string | null;
  body: string;
  truncated: boolean;
}

export class SsrfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfError';
  }
}

// ---------------------------------------------------------------------------
// IP classification (pure)
// ---------------------------------------------------------------------------

/** Parse a dotted-quad IPv4 string to a 32-bit unsigned int, or null. */
export function parseIpv4(host: string): number | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map((p) => Number(p));
  if (parts.some((p) => p < 0 || p > 255)) return null;
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function inV4(ip: number, cidr: string): boolean {
  const [base, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const baseInt = parseIpv4(base)!;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ip & mask) === (baseInt & mask);
}

const BLOCKED_V4_CIDRS = [
  '0.0.0.0/8', // "this" network / unspecified
  '10.0.0.0/8', // private
  '100.64.0.0/10', // CGNAT
  '127.0.0.0/8', // loopback
  '169.254.0.0/16', // link-local (incl. cloud metadata 169.254.169.254)
  '172.16.0.0/12', // private
  '192.0.0.0/24', // IETF protocol assignments
  '192.0.2.0/24', // TEST-NET-1
  '192.88.99.0/24', // 6to4 relay anycast
  '192.168.0.0/16', // private
  '198.18.0.0/15', // benchmarking
  '198.51.100.0/24', // TEST-NET-2
  '203.0.113.0/24', // TEST-NET-3
  '224.0.0.0/4', // multicast
  '240.0.0.0/4', // reserved (incl. 255.255.255.255)
];

function isBlockedV4(ip: number): boolean {
  return BLOCKED_V4_CIDRS.some((c) => inV4(ip, c));
}

/** Expand an IPv6 string to its 8 16-bit groups, or null if unparseable. */
export function parseIpv6Groups(host: string): number[] | null {
  let s = host.trim();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  // Strip zone id (e.g. %eth0).
  const pct = s.indexOf('%');
  if (pct >= 0) s = s.slice(0, pct);
  if (!s.includes(':')) return null;

  // Handle embedded IPv4 tail (e.g. ::ffff:192.168.0.1).
  let v4Tail: number[] | null = null;
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseIpv4(tail);
    if (v4 === null) return null;
    v4Tail = [(v4 >>> 16) & 0xffff, v4 & 0xffff];
    s = s.slice(0, lastColon + 1) + '0:0';
  }

  const halves = s.split('::');
  if (halves.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    for (const g of part.split(':')) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  let head: number[];
  let tailGroups: number[];
  if (halves.length === 2) {
    const h = parseGroups(halves[0]);
    const t = parseGroups(halves[1]);
    if (!h || !t) return null;
    const missing = 8 - h.length - t.length;
    if (missing < 0) return null;
    head = h;
    tailGroups = [...Array(missing).fill(0), ...t];
  } else {
    const all = parseGroups(halves[0]);
    if (!all) return null;
    head = all;
    tailGroups = [];
  }

  let groups = [...head, ...tailGroups];
  if (v4Tail) {
    // Replace the placeholder "0:0" we appended with the real v4 tail groups.
    groups = groups.slice(0, 6).concat(v4Tail);
  }
  if (groups.length !== 8) return null;
  return groups;
}

function isBlockedV6(groups: number[]): boolean {
  const [g0, g1] = groups;
  const isZero = groups.every((g) => g === 0);
  if (isZero) return true; // ::
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1 loopback

  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible → check embedded v4.
  if (
    groups.slice(0, 5).every((g) => g === 0) &&
    (groups[5] === 0xffff || groups[5] === 0)
  ) {
    const v4 = ((groups[6] << 16) | groups[7]) >>> 0;
    return isBlockedV4(v4);
  }
  // NAT64 64:ff9b::/96 → embedded v4.
  if (g0 === 0x0064 && g1 === 0xff9b) {
    const v4 = ((groups[6] << 16) | groups[7]) >>> 0;
    return isBlockedV4(v4);
  }

  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g0 === 0x2001 && g1 === 0x0db8) return true; // 2001:db8::/32 documentation
  return false;
}

/** True if an IP literal is private, loopback, link-local, or otherwise reserved. */
export function isPrivateOrReservedIp(ip: string): boolean {
  const v4 = parseIpv4(ip);
  if (v4 !== null) return isBlockedV4(v4);
  const v6 = parseIpv6Groups(ip);
  if (v6 !== null) return isBlockedV6(v6);
  // Not a recognisable IP literal → caller must resolve via DNS.
  return false;
}

/** Whether a host string is itself an IP literal (v4 or bracketed/plain v6). */
export function isIpLiteral(host: string): boolean {
  return parseIpv4(host) !== null || parseIpv6Groups(host) !== null;
}

/** Assert the URL uses an allowed scheme; throws `SsrfError` otherwise. */
export function assertSchemeAllowed(url: URL): void {
  if (!(ALLOWED_SCHEMES as readonly string[]).includes(url.protocol)) {
    throw new SsrfError(`scheme not allowed: ${url.protocol}`);
  }
}

/**
 * Validate a single hop: scheme + host safety. Resolves DNS via deps when the
 * host is not an IP literal and rejects if any resolved address is private.
 */
export async function assertHopAllowed(url: URL, deps: SafeFetchDeps): Promise<void> {
  assertSchemeAllowed(url);
  const host = url.hostname;
  if (!host) throw new SsrfError('missing host');

  if (isIpLiteral(host)) {
    if (isPrivateOrReservedIp(host.replace(/^\[|\]$/g, ''))) {
      throw new SsrfError(`blocked IP literal: ${host}`);
    }
    return;
  }

  const lower = host.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) {
    throw new SsrfError(`blocked hostname: ${host}`);
  }

  const addrs = await deps.resolveHost(host);
  if (!addrs || addrs.length === 0) {
    throw new SsrfError(`could not resolve host: ${host}`);
  }
  for (const addr of addrs) {
    if (isPrivateOrReservedIp(addr)) {
      throw new SsrfError(`host ${host} resolves to blocked address ${addr}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Safe fetch
// ---------------------------------------------------------------------------

/**
 * Fetch a user-submitted URL with all SSRF guards applied. Follows redirects
 * manually (re-validating each hop), enforces a timeout, caps response size,
 * and verifies content type.
 */
export async function safeFetch(
  rawUrl: string,
  deps: SafeFetchDeps,
  opts: SafeFetchOptions,
): Promise<SafeFetchResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const maxRedirects = opts.maxRedirects ?? 3;
  const allowedContentTypes = opts.allowedContentTypes ?? DEFAULT_ALLOWED_CONTENT_TYPES;

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SsrfError(`invalid URL: ${rawUrl}`);
  }

  let redirects = 0;
  // Redirect loop.
  // eslint-disable-next-line no-constant-condition
  while (true) {
    await assertHopAllowed(url, deps);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    let res: Response;
    try {
      res = await fetchImpl(url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5', ...opts.headers },
      });
    } finally {
      clearTimeout(timer);
    }

    // Manual redirect handling.
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        throw new SsrfError(`redirect without location (status ${res.status})`);
      }
      if (redirects >= maxRedirects) {
        throw new SsrfError(`too many redirects (> ${maxRedirects})`);
      }
      redirects += 1;
      try {
        url = new URL(location, url);
      } catch {
        throw new SsrfError(`invalid redirect location: ${location}`);
      }
      // Drain/close the body before the next hop.
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      continue;
    }

    const contentType = res.headers.get('content-type');
    const mediaType = (contentType ?? '').split(';')[0].trim().toLowerCase();
    // A missing/empty content-type is disallowed — do not read opaque bodies.
    if (!mediaType || !allowedContentTypes.includes(mediaType)) {
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      throw new SsrfError(`disallowed content-type: ${mediaType}`);
    }

    const { text, truncated } = await readCapped(res, opts.maxBytes);
    return {
      status: res.status,
      finalUrl: url.toString(),
      contentType,
      body: text,
      truncated,
    };
  }
}

/** Read a response body up to `maxBytes`, aborting the stream once exceeded. */
async function readCapped(res: Response, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  const body = res.body;
  if (!body) {
    const text = await res.text();
    if (text.length > maxBytes) {
      return { text: text.slice(0, maxBytes), truncated: true };
    }
    return { text, truncated: false };
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        chunks.push(value.slice(0, value.byteLength - (total - maxBytes)));
        truncated = true;
        try {
          await reader.cancel();
        } catch {
          /* ignore */
        }
        break;
      }
      chunks.push(value);
    }
  }
  const merged = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { text: new TextDecoder().decode(merged), truncated };
}
