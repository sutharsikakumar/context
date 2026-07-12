/**
 * Query embedding adapter.
 *
 * LOCAL / TEMPORARY: this is a minimal, self-contained embedding adapter so the
 * search function can prove out end-to-end without the shared `_shared/ai`
 * module (built concurrently by Agent 3). At integration the orchestrator should
 * swap `getQueryEmbedding` to call the shared `EmbeddingProvider` so query and
 * document embeddings are produced by exactly the same function. The fake mode
 * mirrors the state doc convention: hash text -> 768-dim unit vector.
 *
 * The deterministic fake (`fakeEmbedding`) and `toPgVectorLiteral` are pure and
 * tested. `getQueryEmbedding` takes its configuration and fetch implementation
 * as arguments, so it has no Deno-only dependency and is unit-testable.
 */

import { EMBEDDING_DIMENSIONS_DEFAULT } from '../_shared/contracts/index.ts';

export const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';

/** FNV-1a 32-bit hash — stable across runtimes, no crypto dependency. */
function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic mulberry32 PRNG. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Produce a deterministic unit-length embedding for `text`. Same text always
 * yields the same vector; different text yields a different direction. Intended
 * only for local development and tests, not for retrieval quality.
 */
export function fakeEmbedding(text: string, dimensions: number = EMBEDDING_DIMENSIONS_DEFAULT): number[] {
  const rand = mulberry32(fnv1a(text.trim().toLowerCase()) || 1);
  const vec = new Array<number>(dimensions);
  let norm = 0;
  for (let i = 0; i < dimensions; i++) {
    // Map [0,1) to [-1,1) so vectors span the space.
    const v = rand() * 2 - 1;
    vec[i] = v;
    norm += v * v;
  }
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < dimensions; i++) vec[i] /= norm;
  return vec;
}

/** Format a JS number array as a pgvector literal, e.g. "[0.1,0.2,...]". */
export function toPgVectorLiteral(vec: number[]): string {
  return `[${vec.join(',')}]`;
}

export interface EmbeddingConfig {
  /** 'fake' | 'gemini'. Anything other than 'gemini' uses the fake provider. */
  provider: string;
  model: string;
  dimensions: number;
  apiKey?: string;
}

export interface QueryEmbeddingResult {
  vector: number[];
  dimensions: number;
  model: string;
  fake: boolean;
}

/**
 * Generate a query embedding. Falls back to the deterministic fake provider
 * whenever the provider is not 'gemini' or no API key is configured, so the
 * function always works locally.
 */
export async function getQueryEmbedding(
  text: string,
  config: EmbeddingConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<QueryEmbeddingResult> {
  const dimensions = config.dimensions || EMBEDDING_DIMENSIONS_DEFAULT;
  const useGemini = config.provider === 'gemini' && !!config.apiKey;

  if (!useGemini) {
    return { vector: fakeEmbedding(text, dimensions), dimensions, model: 'fake-embedding', fake: true };
  }

  const model = config.model || DEFAULT_EMBEDDING_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${config.apiKey}`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model: `models/${model}`,
      content: { parts: [{ text }] },
      outputDimensionality: dimensions,
      taskType: 'RETRIEVAL_QUERY',
    }),
  });
  if (!res.ok) {
    throw new Error(`Embedding provider error: ${res.status} ${await res.text().catch(() => '')}`);
  }
  const json = (await res.json()) as { embedding?: { values?: number[] } };
  const values = json.embedding?.values;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('Embedding provider returned no vector');
  }
  return { vector: values, dimensions: values.length, model, fake: false };
}
