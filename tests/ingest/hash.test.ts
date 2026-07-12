import { describe, it, expect } from 'vitest';
import {
  buildContentHashInput,
  computeContentHash,
  fnv1a64,
} from '../../supabase/functions/ingest-memory/hash.ts';

describe('fnv1a64', () => {
  it('is deterministic and 16-char hex', () => {
    const a = fnv1a64('hello world');
    const b = fnv1a64('hello world');
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it('differs for different input', () => {
    expect(fnv1a64('a')).not.toBe(fnv1a64('b'));
  });
});

describe('computeContentHash', () => {
  it('prefers canonicalUrl over sourceUrl', () => {
    const withCanonical = computeContentHash({
      sourceType: 'web_url',
      canonicalUrl: 'https://example.com/x',
      sourceUrl: 'https://example.com/x?utm_source=y',
    });
    const canonicalAsSource = computeContentHash({
      sourceType: 'web_url',
      sourceUrl: 'https://example.com/x',
    });
    expect(withCanonical).toBe(canonicalAsSource);
  });

  it('is stable for identical content and prefixed', () => {
    const parts = { sourceType: 'text', rawText: 'remember this' };
    expect(computeContentHash(parts)).toBe(computeContentHash(parts));
    expect(computeContentHash(parts)).toMatch(/^fnv1a64:[0-9a-f]{16}$/);
  });

  it('field-tags so text vs url cannot collide trivially', () => {
    const asText = buildContentHashInput({ sourceType: 'text', rawText: 'https://x.com' });
    const asUrl = buildContentHashInput({ sourceType: 'web_url', sourceUrl: 'https://x.com' });
    expect(asText).not.toBe(asUrl);
  });
});
