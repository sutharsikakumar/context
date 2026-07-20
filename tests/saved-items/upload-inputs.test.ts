import { describe, expect, it } from 'vitest';

import {
  isLikelyScreenshot,
  normalizeLink,
  sharedItemInputFromLink,
  sharedItemInputFromPickedDocument,
  sharedItemInputFromPickedMedia,
  sharedItemInputFromText,
  sourceTypeForMime,
} from '../../src/services/saved-items/uploadInputs.ts';

describe('normalizeLink', () => {
  it('accepts full URLs and preserves them', () => {
    expect(normalizeLink('https://www.instagram.com/reel/abc/')).toBe(
      'https://www.instagram.com/reel/abc/',
    );
  });

  it('adds https:// to bare domains people actually type', () => {
    expect(normalizeLink('example.com/post')).toBe('https://example.com/post');
    expect(normalizeLink('  maps.app.goo.gl/xyz  ')).toBe('https://maps.app.goo.gl/xyz');
  });

  it('rejects text that cannot be a link', () => {
    expect(normalizeLink('')).toBeNull();
    expect(normalizeLink('just some words')).toBeNull();
    expect(normalizeLink('notadomain')).toBeNull();
    expect(normalizeLink('javascript://example.com/alert(1)')).toBeNull();
  });
});

describe('sharedItemInputFromLink', () => {
  it('produces a url item with an optional trimmed note', () => {
    const input = sharedItemInputFromLink('example.com', '  ramen place  ');
    expect(input).toEqual({
      sourceType: 'url',
      originalUrl: 'https://example.com/',
      userNote: 'ramen place',
    });
  });

  it('returns null for invalid links and empty notes stay undefined', () => {
    expect(sharedItemInputFromLink('nope')).toBeNull();
    expect(sharedItemInputFromLink('example.com', '   ')?.userNote).toBeUndefined();
  });
});

describe('sharedItemInputFromText', () => {
  it('preserves the text verbatim including line breaks', () => {
    const text = 'line one\n\nline three';
    expect(sharedItemInputFromText(text)?.sharedText).toBe(text);
  });

  it('rejects blank input', () => {
    expect(sharedItemInputFromText('   \n  ')).toBeNull();
  });
});

describe('sharedItemInputFromPickedMedia', () => {
  it('maps photos and detects screenshots via filename', () => {
    const input = sharedItemInputFromPickedMedia({
      uri: 'file:///tmp/IMG_0001.png',
      type: 'image',
      mimeType: 'image/png',
      fileName: 'Screenshot 2026-07-19 at 09.12.01.png',
    });
    expect(input.sourceType).toBe('image');
    expect(input.localAssetUri).toBe('file:///tmp/IMG_0001.png');
    expect(input.sourceApp).toBe('Screenshots');
  });

  it('maps videos and defaults sourceApp to Photos', () => {
    const input = sharedItemInputFromPickedMedia({
      uri: 'file:///tmp/clip.mov',
      type: 'video',
      mimeType: 'video/quicktime',
      fileName: 'clip.mov',
    });
    expect(input.sourceType).toBe('video');
    expect(input.sourceApp).toBe('Photos');
  });
});

describe('sharedItemInputFromPickedDocument', () => {
  it('keeps true media types and falls back to document', () => {
    expect(sourceTypeForMime('image/jpeg')).toBe('image');
    expect(sourceTypeForMime('video/mp4')).toBe('video');
    expect(sourceTypeForMime('application/pdf')).toBe('document');
    expect(sourceTypeForMime(null)).toBe('document');

    const input = sharedItemInputFromPickedDocument({
      uri: 'file:///tmp/menu.pdf',
      name: 'menu.pdf',
      mimeType: 'application/pdf',
    });
    expect(input.sourceType).toBe('document');
    expect(input.originalFilename).toBe('menu.pdf');
    expect(input.sourceApp).toBe('Files');
  });
});

describe('isLikelyScreenshot', () => {
  it('matches common screenshot filename patterns', () => {
    expect(isLikelyScreenshot('Screenshot_20260719-091201.png')).toBe(true);
    expect(isLikelyScreenshot('Screen Shot 2026-07-19.png')).toBe(true);
    expect(isLikelyScreenshot('IMG_0001.HEIC')).toBe(false);
    expect(isLikelyScreenshot(undefined)).toBe(false);
  });
});
