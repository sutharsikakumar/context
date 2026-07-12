/**
 * POST /functions/v1/process-memory  (Supabase Edge Function, Deno)
 *
 * Two modes (brief §8 triggering):
 *   - Manual dev trigger: body `{ "memoryId": "<uuid>" }` processes one memory.
 *   - Queue consumer: empty body (or `{}`) drains one batch from the
 *     `memory-processing` pgmq queue and archives terminal outcomes.
 *
 * This is an internal/service function: it must be invoked with the service-role
 * key (Authorization: Bearer <service_role>). It never trusts a user token.
 *
 * All business logic lives in the sibling pure modules (pipeline / consumer /
 * store / metadata-fetch), so this file is the only Deno/npm-coupled surface.
 */
// Supabase Edge Runtime (Deno 2) supports npm specifiers.
import { createClient } from 'npm:@supabase/supabase-js@2';

import { MEMORY_ASSETS_BUCKET, type MemoryProcessingMessage } from '../_shared/contracts/index.ts';
import { providersFromEnv } from '../_shared/ai/provider.ts';
import type { SafeFetchDeps } from '../_shared/extraction/ssrf.ts';
import { consumeBatch, type QueueClient, type QueueMessage } from './consumer.ts';
import { makeMetadataFetcher } from './metadata-fetch.ts';
import { processMemory, type ProcessMemoryDeps } from './pipeline.ts';
import { createSupabaseStore } from './store.ts';

const QUEUE_NAME = Deno.env.get('MEMORY_QUEUE_NAME') ?? 'memory-processing';
const MAX_ATTEMPTS = Number(Deno.env.get('MAX_PROCESSING_ATTEMPTS') ?? '3') || 3;
const FETCH_TIMEOUT_MS = Number(Deno.env.get('FETCH_TIMEOUT_MS') ?? '8000') || 8000;
const MAX_FETCH_BYTES = Number(Deno.env.get('MAX_FETCH_BYTES') ?? '5000000') || 5_000_000;
const VISIBILITY_TIMEOUT_S = Number(Deno.env.get('QUEUE_VISIBILITY_TIMEOUT_S') ?? '60') || 60;
const BATCH_SIZE = Number(Deno.env.get('QUEUE_BATCH_SIZE') ?? '5') || 5;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// deno-lint-ignore no-explicit-any
type AnyClient = any;

const jsonHeaders = { 'content-type': 'application/json' };

function unauthorized(): Response {
  return new Response(
    JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Service credentials required.', retryable: false } }),
    { status: 401, headers: jsonHeaders },
  );
}

/**
 * Constant-time bearer check against the service-role key: compare fixed-length
 * SHA-256 digests so the comparison cannot leak prefix length via timing.
 */
async function isServiceRole(authHeader: string | null): Promise<boolean> {
  if (!authHeader) return false;
  const m = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(m[1])),
    crypto.subtle.digest('SHA-256', enc.encode(SUPABASE_SERVICE_ROLE_KEY)),
  ]);
  const av = new Uint8Array(a);
  const bv = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < av.length; i++) diff |= av[i] ^ bv[i];
  return diff === 0;
}

/** SSRF fetch deps backed by Deno DNS resolution + global fetch. */
function makeSafeFetchDeps(): SafeFetchDeps {
  return {
    async resolveHost(hostname: string): Promise<string[]> {
      const out: string[] = [];
      for (const kind of ['A', 'AAAA'] as const) {
        try {
          const recs = await Deno.resolveDns(hostname, kind);
          out.push(...recs);
        } catch {
          /* ignore per record type */
        }
      }
      return out;
    },
    fetchImpl: fetch,
  };
}

function makeQueueClient(client: AnyClient): QueueClient {
  return {
    async read(queueName, vtSeconds, qty): Promise<QueueMessage[]> {
      // PostgREST does not expose the pgmq schema; go through the
      // service-role-only public wrappers (migration 0004).
      const { data, error } = await client
        .rpc('pgmq_read', { p_queue_name: queueName, p_vt: vtSeconds, p_qty: qty });
      if (error) throw new Error(`pgmq.read failed: ${error.message}`);
      const rows = (data ?? []) as Array<{ msg_id: number; read_ct: number; message: MemoryProcessingMessage }>;
      return rows.map((r) => ({ msgId: r.msg_id, readCt: r.read_ct, message: r.message }));
    },
    async archive(queueName, msgId): Promise<void> {
      const { error } = await client
        .rpc('pgmq_archive', { p_queue_name: queueName, p_msg_id: msgId });
      if (error) throw new Error(`pgmq.archive failed: ${error.message}`);
    },
  };
}

function buildPipelineDeps(client: AnyClient): ProcessMemoryDeps {
  const providers = providersFromEnv(Deno.env.toObject(), { fetchImpl: fetch });
  const store = createSupabaseStore(client, { assetsBucket: MEMORY_ASSETS_BUCKET });
  const fetchMetadata = makeMetadataFetcher({
    deps: makeSafeFetchDeps(),
    config: { timeoutMs: FETCH_TIMEOUT_MS, maxBytes: MAX_FETCH_BYTES, maxRedirects: 3 },
  });
  return {
    store,
    extraction: providers.extraction,
    embedding: providers.embedding,
    fetchMetadata,
    maxAttempts: MAX_ATTEMPTS,
    providerName: providers.config.provider,
  };
}

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: jsonHeaders });
  if (req.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: { code: 'INVALID_REQUEST', message: 'Use POST.', retryable: false } }),
      { status: 405, headers: jsonHeaders },
    );
  }
  if (!(await isServiceRole(req.headers.get('Authorization')))) return unauthorized();

  let body: { memoryId?: string } = {};
  try {
    const text = await req.text();
    if (text.trim() !== '') body = JSON.parse(text);
  } catch {
    return new Response(
      JSON.stringify({ error: { code: 'INVALID_REQUEST', message: 'Body must be JSON.', retryable: false } }),
      { status: 400, headers: jsonHeaders },
    );
  }

  const client = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const deps = buildPipelineDeps(client);

  // Manual dev trigger: single memory (may reprocess a terminal memory).
  if (body.memoryId) {
    const result = await processMemory(body.memoryId, deps, { reprocess: true });
    return new Response(JSON.stringify({ mode: 'manual', result }), { status: 200, headers: jsonHeaders });
  }

  // Queue consumer: drain one batch.
  const queue = makeQueueClient(client);
  const summary = await consumeBatch(
    queue,
    (message) => processMemory(message.memoryId, deps),
    {
      queueName: QUEUE_NAME,
      visibilityTimeoutSeconds: VISIBILITY_TIMEOUT_S,
      batchSize: BATCH_SIZE,
      // Poison guard trips only after the pipeline's own retry budget.
      maxReadCount: MAX_ATTEMPTS + 1,
      markPoisoned: (memoryId) =>
        deps.store.markFailure(memoryId, {
          status: 'failed',
          failureCode: 'processing_failed',
          failureMessage: 'Processing could not complete after repeated attempts.',
          incrementAttempt: false,
        }),
    },
  );
  return new Response(JSON.stringify({ mode: 'consumer', summary }), { status: 200, headers: jsonHeaders });
}

Deno.serve(async (req: Request): Promise<Response> => {
  try {
    return await handle(req);
  } catch (err) {
    // Log identifiers/shape only — never tokens or bodies (brief §12).
    console.error('process-memory unhandled error:', (err as Error)?.message);
    return new Response(
      JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'Processing failed.', retryable: true } }),
      { status: 500, headers: jsonHeaders },
    );
  }
});
