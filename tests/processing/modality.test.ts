import { describe, it, expect } from 'vitest';
import {
  buildExtractionInput,
  detectModality,
  isUrlOnlyModality,
  type ProcessableMemory,
} from '../../supabase/functions/_shared/extraction/modality.ts';
import type { SourceMetadata } from '../../supabase/functions/_shared/extraction/metadata.ts';

function mem(over: Partial<ProcessableMemory> = {}): ProcessableMemory {
  return { id: 'm', sourceType: 'text', ...over };
}

describe('detectModality', () => {
  it('maps declared source types', () => {
    expect(detectModality(mem({ sourceType: 'text' }))).toBe('text');
    expect(detectModality(mem({ sourceType: 'youtube' }))).toBe('youtube');
    expect(detectModality(mem({ sourceType: 'instagram' }))).toBe('instagram');
    expect(detectModality(mem({ sourceType: 'screenshot' }))).toBe('image');
    expect(detectModality(mem({ sourceType: 'photo' }))).toBe('image');
    expect(detectModality(mem({ sourceType: 'video' }))).toBe('video');
    expect(detectModality(mem({ sourceType: 'file' }))).toBe('file');
  });

  it('recovers youtube/instagram from a generic web_url', () => {
    expect(detectModality(mem({ sourceType: 'web_url', sourceUrl: 'https://youtu.be/abc12345678' }))).toBe('youtube');
    expect(detectModality(mem({ sourceType: 'web_url', sourceUrl: 'https://www.instagram.com/p/xyz/' }))).toBe('instagram');
    expect(detectModality(mem({ sourceType: 'web_url', sourceUrl: 'https://example.com/a' }))).toBe('web');
  });

  it('falls back by available fields for unknown source type', () => {
    expect(detectModality(mem({ sourceType: 'unknown', rawText: 'hi' }))).toBe('text');
    expect(detectModality(mem({ sourceType: 'unknown', assetPath: 'u/m/x.png' }))).toBe('image');
    expect(detectModality(mem({ sourceType: 'unknown' }))).toBe('unknown');
  });
});

describe('isUrlOnlyModality', () => {
  it('is true only for web/youtube/instagram', () => {
    expect(isUrlOnlyModality('web')).toBe(true);
    expect(isUrlOnlyModality('youtube')).toBe(true);
    expect(isUrlOnlyModality('instagram')).toBe(true);
    expect(isUrlOnlyModality('text')).toBe(false);
    expect(isUrlOnlyModality('image')).toBe(false);
  });
});

describe('buildExtractionInput', () => {
  it('passes raw text through for text modality', () => {
    const { input, metadataMissing, partial } = buildExtractionInput(mem({ rawText: 'hello' }), undefined, undefined);
    expect(input.rawText).toBe('hello');
    expect(metadataMissing).toBe(false);
    expect(partial).toBe(false);
  });

  it('flags metadataMissing when a URL source has no fetched metadata', () => {
    const memory = mem({ sourceType: 'web_url', sourceUrl: 'https://example.com/a' });
    const { metadataMissing } = buildExtractionInput(memory, undefined, undefined);
    expect(metadataMissing).toBe(true);
  });

  it('includes fetched metadata and prefers canonical URL', () => {
    const memory = mem({ sourceType: 'web_url', sourceUrl: 'https://example.com/a', canonicalUrl: 'https://example.com/canon' });
    const metadata: SourceMetadata = { available: true, title: 'T', description: 'D', provider: 'web' };
    const { input, metadataMissing } = buildExtractionInput(memory, metadata, undefined);
    expect(metadataMissing).toBe(false);
    expect(input.sourceUrl).toBe('https://example.com/canon');
    expect(input.sourceMetadata?.title).toBe('T');
    expect(input.sourceMetadata).not.toHaveProperty('available');
  });

  it('marks video partial when no signed URL is available', () => {
    const { partial } = buildExtractionInput(mem({ sourceType: 'video', assetPath: 'u/m/v.mp4' }), undefined, undefined);
    expect(partial).toBe(true);
    const withUrl = buildExtractionInput(mem({ sourceType: 'video', assetPath: 'u/m/v.mp4' }), undefined, 'https://signed/v');
    expect(withUrl.partial).toBe(false);
    expect(withUrl.input.assetSignedUrl).toBe('https://signed/v');
  });
});
