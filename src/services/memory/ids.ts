/**
 * Pure ID / path / mime helpers. No React Native or native-module imports, so
 * this module is fully unit-testable under vitest.
 */

/**
 * RFC-4122 v4 UUID. Prefers a platform crypto RNG when available
 * (`globalThis.crypto.randomUUID` / `getRandomValues`), falling back to
 * Math.random. Adequate for client-generated memory ids and idempotency keys;
 * the server treats these as opaque.
 */
export function generateUuid(): string {
  const cryptoObj: Crypto | undefined = (globalThis as { crypto?: Crypto }).crypto;
  if (cryptoObj?.randomUUID) {
    return cryptoObj.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (cryptoObj?.getRandomValues) {
    cryptoObj.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  // Per RFC 4122 §4.4: set version (4) and variant (10xx).
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex: string[] = [];
  for (let i = 0; i < 256; i++) hex.push((i + 0x100).toString(16).slice(1));
  const b = bytes;
  return (
    hex[b[0]] + hex[b[1]] + hex[b[2]] + hex[b[3]] + '-' +
    hex[b[4]] + hex[b[5]] + '-' +
    hex[b[6]] + hex[b[7]] + '-' +
    hex[b[8]] + hex[b[9]] + '-' +
    hex[b[10]] + hex[b[11]] + hex[b[12]] + hex[b[13]] + hex[b[14]] + hex[b[15]]
  );
}

const MIME_EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
};

/**
 * Derives a lowercase file extension (no dot) from a mime type and/or filename.
 * Falls back to `bin` when nothing usable is found.
 */
export function extensionForAsset(mimeType?: string, filename?: string): string {
  if (mimeType) {
    const normalized = mimeType.split(';')[0].trim().toLowerCase();
    if (MIME_EXTENSION[normalized]) return MIME_EXTENSION[normalized];
    const subtype = normalized.split('/')[1];
    if (subtype && /^[a-z0-9]+$/.test(subtype)) return subtype;
  }
  if (filename) {
    const dot = filename.lastIndexOf('.');
    if (dot > -1 && dot < filename.length - 1) {
      const ext = filename.slice(dot + 1).toLowerCase();
      if (/^[a-z0-9]+$/.test(ext)) return ext;
    }
  }
  return 'bin';
}

/**
 * Storage object path within the private `memory-assets` bucket.
 * Convention (locked): `{userId}/{memoryId}/original.{ext}`.
 */
export function buildAssetPath(userId: string, memoryId: string, ext: string): string {
  return `${userId}/${memoryId}/original.${ext}`;
}

/**
 * Deterministic idempotency key. When the caller supplies one it is used as-is;
 * otherwise it is derived from the pre-assigned memory id so client retries of
 * the same logical save collapse to one row.
 */
export function buildIdempotencyKey(memoryId: string, explicit?: string): string {
  return explicit ?? `mem:${memoryId}`;
}
