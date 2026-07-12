import { describe, it, expect } from 'vitest';
import {
  canonicalizeUrl,
  detectUrlSourceType,
} from '../../supabase/functions/ingest-memory/url.ts';

describe('detectUrlSourceType', () => {
  it('detects youtube across host variants', () => {
    for (const u of [
      'https://www.youtube.com/watch?v=abcdEFGH123',
      'https://youtu.be/abcdEFGH123',
      'https://m.youtube.com/watch?v=abcdEFGH123',
      'https://music.youtube.com/watch?v=abcdEFGH123',
    ]) {
      expect(detectUrlSourceType(u)).toBe('youtube');
    }
  });

  it('detects instagram', () => {
    expect(detectUrlSourceType('https://www.instagram.com/reel/CxYz123/')).toBe('instagram');
    expect(detectUrlSourceType('https://instagram.com/p/AbC123/')).toBe('instagram');
  });

  it('falls back to web_url for generic sites', () => {
    expect(detectUrlSourceType('https://example.com/some/article')).toBe('web_url');
  });

  it('returns null for non-http(s) or invalid input', () => {
    expect(detectUrlSourceType('ftp://example.com')).toBeNull();
    expect(detectUrlSourceType('javascript:alert(1)')).toBeNull();
    expect(detectUrlSourceType('not a url')).toBeNull();
  });
});

describe('canonicalizeUrl - youtube', () => {
  it('normalizes watch, youtu.be, shorts and embed to canonical watch URL', () => {
    const expected = 'https://www.youtube.com/watch?v=abcdEFGH123';
    expect(canonicalizeUrl('https://www.youtube.com/watch?v=abcdEFGH123&t=30s')).toBe(expected);
    expect(canonicalizeUrl('https://youtu.be/abcdEFGH123?si=track')).toBe(expected);
    expect(canonicalizeUrl('https://www.youtube.com/shorts/abcdEFGH123')).toBe(expected);
    expect(canonicalizeUrl('https://www.youtube.com/embed/abcdEFGH123')).toBe(expected);
  });
});

describe('canonicalizeUrl - instagram', () => {
  it('normalizes reel/reels/p and strips tracking query', () => {
    expect(canonicalizeUrl('https://instagram.com/reel/CxYz123/?igshid=abc')).toBe(
      'https://www.instagram.com/reel/CxYz123/',
    );
    expect(canonicalizeUrl('https://www.instagram.com/reels/CxYz123')).toBe(
      'https://www.instagram.com/reel/CxYz123/',
    );
    expect(canonicalizeUrl('https://www.instagram.com/p/AbC123/')).toBe(
      'https://www.instagram.com/p/AbC123/',
    );
  });
});

describe('canonicalizeUrl - generic', () => {
  it('lowercases scheme/host, drops fragment and tracking params, sorts the rest', () => {
    const out = canonicalizeUrl('HTTPS://Example.COM/Path/?b=2&utm_source=x&a=1#frag');
    expect(out).toBe('https://example.com/Path?a=1&b=2');
  });

  it('drops default ports and trailing slash on non-root paths', () => {
    expect(canonicalizeUrl('https://example.com:443/foo/')).toBe('https://example.com/foo');
    expect(canonicalizeUrl('http://example.com:80/')).toBe('http://example.com/');
  });

  it('strips fbclid/gclid style tracking params', () => {
    expect(canonicalizeUrl('https://shop.example.com/item?id=9&fbclid=zzz&gclid=qqq')).toBe(
      'https://shop.example.com/item?id=9',
    );
  });

  it('returns null for invalid or non-http(s) urls', () => {
    expect(canonicalizeUrl('mailto:a@b.com')).toBeNull();
    expect(canonicalizeUrl('garbage')).toBeNull();
  });

  it('does not perform any network fetch (pure string transform)', () => {
    // If this ever tried to fetch, an unresolvable host would still return a
    // canonical string synchronously.
    expect(canonicalizeUrl('https://this-host-does-not-exist.invalid/x')).toBe(
      'https://this-host-does-not-exist.invalid/x',
    );
  });
});
