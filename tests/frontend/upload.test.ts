import { describe, it, expect } from 'vitest';
import { base64ToArrayBuffer } from '../../src/services/memory/upload.ts';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Standard base64 encoder (no Node Buffer dependency) used to build fixtures. */
function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64[(triple >> 18) & 63];
    out += B64[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[triple & 63] : '=';
  }
  return out;
}

function roundTrip(bytes: Uint8Array): Uint8Array {
  return new Uint8Array(base64ToArrayBuffer(toBase64(bytes)));
}

describe('base64ToArrayBuffer — round trip', () => {
  it('decodes an exact 3-byte group (no padding)', () => {
    const bytes = new Uint8Array([0x4d, 0x61, 0x6e]); // "Man"
    expect(Array.from(roundTrip(bytes))).toEqual([0x4d, 0x61, 0x6e]);
  });

  it('handles one padding char (2 bytes)', () => {
    const bytes = new Uint8Array([0x4d, 0x61]);
    expect(Array.from(roundTrip(bytes))).toEqual([0x4d, 0x61]);
  });

  it('handles two padding chars (1 byte)', () => {
    const bytes = new Uint8Array([0x4d]);
    expect(Array.from(roundTrip(bytes))).toEqual([0x4d]);
  });

  it('round-trips all 256 byte values', () => {
    const bytes = new Uint8Array(256);
    for (let i = 0; i < 256; i++) bytes[i] = i;
    expect(Array.from(roundTrip(bytes))).toEqual(Array.from(bytes));
  });

  it('round-trips a larger pseudo-binary blob and preserves length', () => {
    const bytes = new Uint8Array(1000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) % 256;
    const out = roundTrip(bytes);
    expect(out.length).toBe(bytes.length);
    expect(Array.from(out)).toEqual(Array.from(bytes));
  });

  it('produces an ArrayBuffer of the correct byteLength', () => {
    const buf = base64ToArrayBuffer(toBase64(new Uint8Array([1, 2, 3, 4, 5])));
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBe(5);
  });
});
