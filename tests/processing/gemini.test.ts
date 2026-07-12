import { describe, it, expect } from 'vitest';
import {
  base64Encode,
  buildExtractionParts,
  extractResponseText,
  GeminiEmbeddingProvider,
  GeminiExtractionProvider,
} from '../../supabase/functions/_shared/ai/gemini.ts';
import { MEMORY_EXTRACTION_RESPONSE_SCHEMA } from '../../supabase/functions/_shared/ai/prompt.ts';
import type { ExtractionInput, MemoryExtraction } from '../../supabase/functions/_shared/contracts/index.ts';

function validExtraction(): MemoryExtraction {
  return {
    schemaVersion: '1.0',
    contentType: 'place',
    title: 'Blue Bottle',
    summary: 'coffee',
    normalizedText: 'Blue Bottle coffee',
    entities: [],
    topics: [{ label: 'coffee', confidence: 0.8 }],
    aestheticSignals: [],
    attribution: {
      interestOwner: 'user',
      interestOwnerConfidence: 0.9,
      saveIntent: 'personal_interest',
      saveIntentConfidence: 0.8,
      shouldAffectProfile: true,
      profileImpactConfidence: 0.8,
      rationaleCode: 'clear_personal_interest',
    },
    candidateProfileEvidence: [],
    overallConfidence: 0.85,
    reviewReasons: [],
  };
}

describe('base64Encode', () => {
  it('encodes bytes to standard base64 with padding', () => {
    expect(base64Encode(new TextEncoder().encode('hi'))).toBe('aGk=');
    expect(base64Encode(new TextEncoder().encode('foo'))).toBe('Zm9v');
    expect(base64Encode(new TextEncoder().encode('a'))).toBe('YQ==');
  });
});

describe('extractResponseText', () => {
  it('joins candidate part text', () => {
    const payload = { candidates: [{ content: { parts: [{ text: '{"a":' }, { text: '1}' }] } }] };
    expect(extractResponseText(payload)).toBe('{"a":1}');
  });
  it('returns empty string when absent', () => {
    expect(extractResponseText({})).toBe('');
  });
});

describe('buildExtractionParts', () => {
  it('is text-only when there is no image asset', async () => {
    const input: ExtractionInput = { memoryId: 'm', sourceType: 'text', rawText: 'hello' };
    const parts = await buildExtractionParts(input, fetch, 1000);
    expect(parts).toHaveLength(1);
    expect(parts[0].text).toContain('hello');
  });

  it('inlines an image when a signed URL + image mime are present', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const fakeFetch = (async () =>
      new Response(bytes, { status: 200, headers: { 'content-type': 'image/png' } })) as unknown as typeof fetch;
    const input: ExtractionInput = {
      memoryId: 'm',
      sourceType: 'image',
      mimeType: 'image/png',
      assetSignedUrl: 'https://signed/img',
    };
    const parts = await buildExtractionParts(input, fakeFetch, 1000);
    expect(parts).toHaveLength(2);
    expect(parts[1].inlineData?.mimeType).toBe('image/png');
    expect(parts[1].inlineData?.data).toBe(base64Encode(bytes));
  });
});

describe('GeminiExtractionProvider', () => {
  it('POSTs generateContent with responseSchema and returns a validated extraction', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const payload = {
        candidates: [{ content: { parts: [{ text: JSON.stringify(validExtraction()) }] } }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 34 },
      };
      return new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;

    const provider = new GeminiExtractionProvider({
      apiKey: 'secret',
      extractionModel: 'gemini-3.1-flash-lite',
      embeddingModel: 'gemini-embedding-001',
      embeddingDimensions: 768,
      fetchImpl: fakeFetch,
    });
    const res = await provider.extract({ memoryId: 'm', sourceType: 'text', rawText: 'Blue Bottle coffee' });

    expect(res.model).toBe('gemini-3.1-flash-lite');
    expect(res.extraction.title).toBe('Blue Bottle');
    expect(res.usage?.inputUnits).toBe(12);
    expect(res.usage?.outputUnits).toBe(34);
    expect(calls[0].url).toContain('gemini-3.1-flash-lite:generateContent');
    const body = calls[0].body as { generationConfig: { responseSchema: unknown; responseMimeType: string } };
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.generationConfig.responseSchema).toEqual(MEMORY_EXTRACTION_RESPONSE_SCHEMA);
  });

  it('throws on a non-OK response (retryable upstream)', async () => {
    const fakeFetch = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
    const provider = new GeminiExtractionProvider({
      apiKey: 'k',
      extractionModel: 'm',
      embeddingModel: 'e',
      embeddingDimensions: 768,
      fetchImpl: fakeFetch,
    });
    await expect(provider.extract({ memoryId: 'm', sourceType: 'text', rawText: 'x' })).rejects.toThrow();
  });
});

describe('GeminiEmbeddingProvider', () => {
  it('POSTs embedContent with outputDimensionality and returns the vector', async () => {
    const calls: Array<{ url: string; body: { outputDimensionality: number } }> = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ embedding: { values: [0.1, 0.2, 0.3] } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const provider = new GeminiEmbeddingProvider({
      apiKey: 'k',
      extractionModel: 'm',
      embeddingModel: 'gemini-embedding-001',
      embeddingDimensions: 768,
      fetchImpl: fakeFetch,
    });
    const res = await provider.embed('hello');
    expect(res.vector).toEqual([0.1, 0.2, 0.3]);
    expect(res.model).toBe('gemini-embedding-001');
    expect(calls[0].url).toContain('gemini-embedding-001:embedContent');
    expect(calls[0].body.outputDimensionality).toBe(768);
  });
});
