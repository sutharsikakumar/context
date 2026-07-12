/**
 * AI provider factory (brief §3, §8).
 *
 * Selects the extraction + embedding providers from configuration derived from
 * environment variables:
 *   AI_PROVIDER          'gemini' | 'fake'   (default 'fake' when unset)
 *   GEMINI_API_KEY       required for gemini
 *   EXTRACTION_MODEL     e.g. gemini-3.1-flash-lite
 *   EMBEDDING_MODEL      e.g. gemini-embedding-001
 *   EMBEDDING_DIMENSIONS default 768
 *
 * `resolveProviderConfig` is pure (takes an env record) so provider selection is
 * unit-testable without Deno. The Deno handler passes `Deno.env.toObject()`.
 */

import {
  EMBEDDING_DIMENSIONS_DEFAULT,
  type EmbeddingProvider,
  type ExtractionProvider,
} from '../contracts/index.ts';
import { FakeEmbeddingProvider, FakeExtractionProvider } from './fake.ts';
import { GeminiEmbeddingProvider, GeminiExtractionProvider, type GeminiConfig } from './gemini.ts';

export type AiProviderName = 'gemini' | 'fake';

export interface ProviderConfig {
  provider: AiProviderName;
  extractionModel: string;
  embeddingModel: string;
  embeddingDimensions: number;
  geminiApiKey?: string;
}

export interface AiProviders {
  extraction: ExtractionProvider;
  embedding: EmbeddingProvider;
  config: ProviderConfig;
}

type Env = Record<string, string | undefined>;

function parseDimensions(v: string | undefined): number {
  const n = v ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : EMBEDDING_DIMENSIONS_DEFAULT;
}

/** Derive provider config from an environment record. Pure. */
export function resolveProviderConfig(env: Env): ProviderConfig {
  const raw = (env.AI_PROVIDER ?? 'fake').trim().toLowerCase();
  const provider: AiProviderName = raw === 'gemini' ? 'gemini' : 'fake';
  return {
    provider,
    extractionModel: env.EXTRACTION_MODEL ?? 'gemini-3.1-flash-lite',
    embeddingModel: env.EMBEDDING_MODEL ?? 'gemini-embedding-001',
    embeddingDimensions: parseDimensions(env.EMBEDDING_DIMENSIONS),
    geminiApiKey: env.GEMINI_API_KEY,
  };
}

export interface CreateProvidersOptions {
  /** Injectable fetch for the Gemini provider (tests / proxies). */
  fetchImpl?: typeof fetch;
  apiBase?: string;
  timeoutMs?: number;
}

/**
 * Build the concrete providers for a config. Falls back to the deterministic
 * fake provider when `gemini` is selected without an API key, so the pipeline
 * still runs end-to-end (logged by the caller, never silently in production
 * without a warning).
 */
export function createProviders(
  config: ProviderConfig,
  opts: CreateProvidersOptions = {},
): AiProviders {
  if (config.provider === 'gemini' && config.geminiApiKey) {
    const geminiConfig: GeminiConfig = {
      apiKey: config.geminiApiKey,
      extractionModel: config.extractionModel,
      embeddingModel: config.embeddingModel,
      embeddingDimensions: config.embeddingDimensions,
      fetchImpl: opts.fetchImpl,
      apiBase: opts.apiBase,
      timeoutMs: opts.timeoutMs,
    };
    return {
      extraction: new GeminiExtractionProvider(geminiConfig),
      embedding: new GeminiEmbeddingProvider(geminiConfig),
      config,
    };
  }
  return {
    extraction: new FakeExtractionProvider(),
    embedding: new FakeEmbeddingProvider(config.embeddingDimensions),
    config: { ...config, provider: 'fake' },
  };
}

/** Convenience: resolve config from env and construct providers. */
export function providersFromEnv(env: Env, opts: CreateProvidersOptions = {}): AiProviders {
  return createProviders(resolveProviderConfig(env), opts);
}
