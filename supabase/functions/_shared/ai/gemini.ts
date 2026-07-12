/**
 * Gemini extraction + embedding providers (brief §3, §8).
 *
 * Structured extraction uses the Generative Language API `generateContent` with
 * `responseMimeType: application/json` + `responseSchema` so the model returns
 * schema-constrained JSON (never prose). Embeddings use `embedContent` with
 * `outputDimensionality = EMBEDDING_DIMENSIONS` (768).
 *
 * Model names, dimensions, and the API key are injected via config (sourced from
 * env by the factory) — nothing is hard-coded. `fetch` is injectable so the
 * request-building logic is unit-testable without network; production passes the
 * global `fetch`. The pipeline never calls this provider in tests (fake only).
 */

import {
  type EmbeddingProvider,
  type ExtractionInput,
  type ExtractionProvider,
  type ExtractionProviderResult,
  type MemoryExtraction,
} from '../contracts/index.ts';
import { validateExtraction } from '../extraction/validate.ts';
import {
  buildExtractionUserText,
  EXTRACTION_SYSTEM_PROMPT,
  MEMORY_EXTRACTION_RESPONSE_SCHEMA,
} from './prompt.ts';

const DEFAULT_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export interface GeminiConfig {
  apiKey: string;
  extractionModel: string;
  embeddingModel: string;
  embeddingDimensions: number;
  /** Override the API base (tests / self-hosted proxy). */
  apiBase?: string;
  /** Injectable fetch; defaults to the global. */
  fetchImpl?: typeof fetch;
  /** Request timeout in ms. */
  timeoutMs?: number;
}

class GeminiHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'GeminiHttpError';
  }
}

async function timedFetch(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

interface GeminiPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

/**
 * Build the multimodal parts for extraction. When a signed asset URL is present
 * for an image, the bytes are fetched and inlined as base64 (Gemini cannot fetch
 * arbitrary private URLs itself). Non-image assets are described in text only.
 */
export async function buildExtractionParts(
  input: ExtractionInput,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<GeminiPart[]> {
  const parts: GeminiPart[] = [{ text: buildExtractionUserText(input) }];
  const mime = input.mimeType ?? '';
  if (input.assetSignedUrl && mime.startsWith('image/')) {
    try {
      const res = await timedFetch(fetchImpl, input.assetSignedUrl, { method: 'GET' }, timeoutMs);
      if (res.ok) {
        const buf = new Uint8Array(await res.arrayBuffer());
        parts.push({ inlineData: { mimeType: mime, data: base64Encode(buf) } });
      }
    } catch {
      // Fall back to text-only description; extraction still proceeds.
    }
  }
  return parts;
}

/** Minimal base64 encoder (no Deno/Node-only dependency). */
export function base64Encode(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += chars[b0 >> 2];
    out += chars[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? chars[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? chars[b2 & 63] : '=';
  }
  return out;
}

/** Pull the JSON text out of a Gemini generateContent response. */
export function extractResponseText(payload: unknown): string {
  const p = payload as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const parts = p?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((x) => x.text ?? '').join('').trim();
}

export class GeminiExtractionProvider implements ExtractionProvider {
  private readonly fetchImpl: typeof fetch;
  private readonly apiBase: string;
  private readonly timeoutMs: number;

  constructor(private readonly config: GeminiConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.apiBase = config.apiBase ?? DEFAULT_API_BASE;
    this.timeoutMs = config.timeoutMs ?? 30_000;
  }

  async extract(input: ExtractionInput): Promise<ExtractionProviderResult> {
    const parts = await buildExtractionParts(input, this.fetchImpl, this.timeoutMs);
    const body = {
      systemInstruction: { parts: [{ text: EXTRACTION_SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: MEMORY_EXTRACTION_RESPONSE_SCHEMA,
        temperature: 0.2,
      },
    };
    const url = `${this.apiBase}/models/${this.config.extractionModel}:generateContent?key=${encodeURIComponent(this.config.apiKey)}`;
    const res = await timedFetch(
      this.fetchImpl,
      url,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      this.timeoutMs,
    );
    if (!res.ok) {
      const detail = await safeText(res);
      throw new GeminiHttpError(res.status, `gemini extract failed (${res.status}): ${detail}`);
    }
    const payload = await res.json();
    const text = extractResponseText(payload);
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      raw = text; // let validate() synthesise a fallback downstream
    }
    // Coerce/repair defensively; the pipeline re-validates and sets needs_review.
    const validation = validateExtraction(raw);
    const extraction: MemoryExtraction = validation.extraction ?? fallbackFromText(text);
    const usage = usageFromPayload(payload);
    return { extraction, usage, model: this.config.extractionModel };
  }
}

function fallbackFromText(text: string): MemoryExtraction {
  const title = (text || 'Saved item').slice(0, 80);
  return {
    schemaVersion: '1.0',
    contentType: 'other',
    title,
    summary: (text || title).slice(0, 280),
    normalizedText: text || title,
    entities: [],
    topics: [],
    aestheticSignals: [],
    attribution: {
      interestOwner: 'unknown',
      interestOwnerConfidence: 0,
      saveIntent: 'unknown',
      saveIntentConfidence: 0,
      shouldAffectProfile: false,
      profileImpactConfidence: 0,
      rationaleCode: 'insufficient_evidence',
    },
    candidateProfileEvidence: [],
    overallConfidence: 0.2,
    reviewReasons: ['extraction_unparseable'],
  };
}

function usageFromPayload(payload: unknown): { inputUnits?: number; outputUnits?: number } {
  const meta = (payload as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } })
    ?.usageMetadata;
  return { inputUnits: meta?.promptTokenCount, outputUnits: meta?.candidatesTokenCount };
}

export class GeminiEmbeddingProvider implements EmbeddingProvider {
  private readonly fetchImpl: typeof fetch;
  private readonly apiBase: string;
  private readonly timeoutMs: number;

  constructor(private readonly config: GeminiConfig) {
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.apiBase = config.apiBase ?? DEFAULT_API_BASE;
    this.timeoutMs = config.timeoutMs ?? 30_000;
  }

  async embed(text: string): Promise<{ vector: number[]; dimensions: number; model: string }> {
    const model = this.config.embeddingModel;
    const modelPath = model.startsWith('models/') ? model.slice('models/'.length) : model;
    const body = {
      model: `models/${modelPath}`,
      content: { parts: [{ text }] },
      outputDimensionality: this.config.embeddingDimensions,
    };
    const url = `${this.apiBase}/models/${modelPath}:embedContent?key=${encodeURIComponent(this.config.apiKey)}`;
    const res = await timedFetch(
      this.fetchImpl,
      url,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      this.timeoutMs,
    );
    if (!res.ok) {
      const detail = await safeText(res);
      throw new GeminiHttpError(res.status, `gemini embed failed (${res.status}): ${detail}`);
    }
    const payload = (await res.json()) as { embedding?: { values?: number[] } };
    const vector = payload?.embedding?.values ?? [];
    if (vector.length === 0) {
      throw new Error('gemini embed returned empty vector');
    }
    return { vector, dimensions: vector.length, model };
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 500);
  } catch {
    return '<no body>';
  }
}
