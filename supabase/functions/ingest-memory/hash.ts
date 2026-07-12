/**
 * Lightweight, deterministic content hash. PURE and synchronous.
 *
 * This is NOT a cryptographic hash. Its only job (brief §7 step 8) is a cheap,
 * stable fingerprint of a memory's addressable content so the processor and
 * future dedup can detect identical inputs. FNV-1a 64-bit rendered as hex.
 */

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

/** FNV-1a 64-bit hash of a string, returned as zero-padded 16-char hex. */
export function fnv1a64(input: string): string {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < input.length; i++) {
    // Hash the UTF-16 code unit's bytes (low then high) for stability.
    const code = input.charCodeAt(i);
    hash = ((hash ^ BigInt(code & 0xff)) * FNV_PRIME) & MASK_64;
    hash = ((hash ^ BigInt((code >> 8) & 0xff)) * FNV_PRIME) & MASK_64;
  }
  return hash.toString(16).padStart(16, '0');
}

export interface ContentHashParts {
  sourceType: string;
  canonicalUrl?: string | null;
  sourceUrl?: string | null;
  rawText?: string | null;
  assetPath?: string | null;
}

/**
 * Build the stable string that gets hashed. Prefers the canonical URL over the
 * raw URL so trivially different links to the same resource hash identically.
 * Field-tagged and newline-separated so different fields can't collide.
 */
export function buildContentHashInput(parts: ContentHashParts): string {
  const url = parts.canonicalUrl ?? parts.sourceUrl ?? '';
  return [
    `t:${parts.sourceType}`,
    `u:${url}`,
    `x:${parts.rawText ?? ''}`,
    `a:${parts.assetPath ?? ''}`,
  ].join('\n');
}

/** Compute the content hash for a memory. Prefixed so the scheme is legible. */
export function computeContentHash(parts: ContentHashParts): string {
  return `fnv1a64:${fnv1a64(buildContentHashInput(parts))}`;
}
