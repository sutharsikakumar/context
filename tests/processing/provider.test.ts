import { describe, it, expect } from 'vitest';
import {
  createProviders,
  providersFromEnv,
  resolveProviderConfig,
} from '../../supabase/functions/_shared/ai/provider.ts';
import { GeminiEmbeddingProvider, GeminiExtractionProvider } from '../../supabase/functions/_shared/ai/gemini.ts';
import { FakeEmbeddingProvider, FakeExtractionProvider } from '../../supabase/functions/_shared/ai/fake.ts';

describe('resolveProviderConfig', () => {
  it('defaults to the fake provider when AI_PROVIDER is unset', () => {
    const c = resolveProviderConfig({});
    expect(c.provider).toBe('fake');
    expect(c.embeddingDimensions).toBe(768);
  });

  it('selects gemini and reads model names + dimensions from env', () => {
    const c = resolveProviderConfig({
      AI_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'key',
      EXTRACTION_MODEL: 'gemini-3.1-flash-lite',
      EMBEDDING_MODEL: 'gemini-embedding-001',
      EMBEDDING_DIMENSIONS: '768',
    });
    expect(c.provider).toBe('gemini');
    expect(c.extractionModel).toBe('gemini-3.1-flash-lite');
    expect(c.embeddingModel).toBe('gemini-embedding-001');
    expect(c.geminiApiKey).toBe('key');
  });

  it('coerces an invalid AI_PROVIDER back to fake', () => {
    expect(resolveProviderConfig({ AI_PROVIDER: 'openai' }).provider).toBe('fake');
  });

  it('falls back to default dimensions on a bad value', () => {
    expect(resolveProviderConfig({ EMBEDDING_DIMENSIONS: 'xyz' }).embeddingDimensions).toBe(768);
  });
});

describe('createProviders', () => {
  it('returns Gemini providers when configured with an API key', () => {
    const p = createProviders(resolveProviderConfig({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }));
    expect(p.extraction).toBeInstanceOf(GeminiExtractionProvider);
    expect(p.embedding).toBeInstanceOf(GeminiEmbeddingProvider);
    expect(p.config.provider).toBe('gemini');
  });

  it('falls back to fake providers when gemini is selected without a key', () => {
    const p = createProviders(resolveProviderConfig({ AI_PROVIDER: 'gemini' }));
    expect(p.extraction).toBeInstanceOf(FakeExtractionProvider);
    expect(p.embedding).toBeInstanceOf(FakeEmbeddingProvider);
    expect(p.config.provider).toBe('fake');
  });

  it('returns fake providers for the fake config', () => {
    const p = providersFromEnv({ AI_PROVIDER: 'fake' });
    expect(p.extraction).toBeInstanceOf(FakeExtractionProvider);
    expect(p.embedding).toBeInstanceOf(FakeEmbeddingProvider);
  });
});
