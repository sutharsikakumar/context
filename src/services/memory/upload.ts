/**
 * React Native asset upload helper. Supabase Storage in RN cannot rely on
 * browser `File`/`Blob` semantics (brief §7 "Upload helper"), so we read the
 * local file as base64 via expo-file-system and convert it to an `ArrayBuffer`,
 * which the storage client uploads reliably.
 *
 * ⚠️ Requires `expo-file-system` (add via `npx expo install expo-file-system`).
 * It is imported dynamically so this module — and the vitest suite that tests
 * the pure `base64ToArrayBuffer` transform — loads without the native package.
 */

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Decodes a base64 string to an `ArrayBuffer` without relying on `atob`/`Buffer`
 * (neither is guaranteed in the React Native runtime). Pure and testable.
 */
export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  // Strip whitespace and padding; `cleaned` holds only data characters. Each
  // base64 char carries 6 bits, so N data chars decode to floor(N*6/8) bytes.
  // (Do NOT also subtract the padding count — the padding is already gone.)
  const cleaned = base64.replace(/[^A-Za-z0-9+/]/g, '');
  const byteLength = Math.floor((cleaned.length * 3) / 4);
  const bytes = new Uint8Array(byteLength);

  const lookup = new Int16Array(256).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i++) {
    lookup[BASE64_ALPHABET.charCodeAt(i)] = i;
  }

  let byteIndex = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = lookup[cleaned.charCodeAt(i)];
    const c1 = lookup[cleaned.charCodeAt(i + 1)];
    const c2 = lookup[cleaned.charCodeAt(i + 2)];
    const c3 = lookup[cleaned.charCodeAt(i + 3)];

    const triple =
      (c0 << 18) | (c1 << 12) | ((c2 < 0 ? 0 : c2) << 6) | (c3 < 0 ? 0 : c3);

    if (byteIndex < byteLength) bytes[byteIndex++] = (triple >> 16) & 0xff;
    if (byteIndex < byteLength) bytes[byteIndex++] = (triple >> 8) & 0xff;
    if (byteIndex < byteLength) bytes[byteIndex++] = triple & 0xff;
  }

  return bytes.buffer;
}

/**
 * Reads a local file URI (e.g. from expo-image-picker / share intent) into an
 * ArrayBuffer suitable for Supabase Storage upload. Dynamically imports
 * expo-file-system so non-native contexts (tests, web bundler analysis) don't
 * require the package to be present.
 *
 * SDK 57: `readAsStringAsync` from the package root is a deprecated stub that
 * throws at runtime — it must come from `expo-file-system/legacy`.
 */
export async function readLocalFileAsArrayBuffer(fileUri: string): Promise<ArrayBuffer> {
  const FileSystem = await import('expo-file-system/legacy');
  const base64 = await FileSystem.readAsStringAsync(fileUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return base64ToArrayBuffer(base64);
}
