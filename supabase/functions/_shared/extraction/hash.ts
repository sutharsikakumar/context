/**
 * Deterministic, dependency-free hashing + PRNG helpers.
 *
 * Pure TypeScript only — no Deno or Node APIs — so these are importable by both
 * the Deno Edge runtime and vitest. Used for idempotency keys (embedding
 * `input_hash`, preference-evidence dedupe keys) and for the deterministic fake
 * embedding provider.
 */

/** FNV-1a 32-bit hash of a string. */
function fnv1a(str: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    // h *= 16777619 (FNV prime), kept in 32-bit space.
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Stable hex digest of arbitrary text. Combines two FNV-1a passes with
 * different seeds to reduce collision probability; returns a 16-char hex string.
 */
export function hashText(text: string): string {
  const a = fnv1a(text, 0x811c9dc5);
  const b = fnv1a(text, 0x9e3779b1);
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/**
 * Stable stringify with sorted object keys, so that logically-equal context
 * objects hash identically regardless of key insertion order.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value ?? null);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(stableStringify).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return (
    '{' +
    keys.map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') +
    '}'
  );
}

/** Hash of a JSON-serialisable value using stable key ordering. */
export function hashJson(value: unknown): string {
  return hashText(stableStringify(value));
}

/** Mulberry32 PRNG seeded from a 32-bit integer. Deterministic across runtimes. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
