/**
 * POST /functions/v1/ingest-memory  (Supabase Edge Function, Deno)
 *
 * Fast authenticated ingestion endpoint (brief §7). Wires together the pure
 * modules in this folder:
 *   auth → validate → resolve source (canonicalize, no fetch) → verify asset
 *   ownership/existence → idempotency → insert memory (status=queued) →
 *   enqueue MemoryProcessingMessage → return CreateMemoryResponse.
 *
 * This file is the ONLY Deno/npm-coupled module; all business logic lives in
 * the sibling `.ts` modules so it is unit-testable under vitest.
 */
// Supabase Edge Runtime (Deno 2) supports npm specifiers.
import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  MEMORY_ASSETS_BUCKET,
  type CreateMemoryResponse,
  type MemoryStatus,
} from '../_shared/contracts/index.ts';
import { authenticateRequest } from '../_shared/auth/authenticate.ts';
import { ApiErrorException } from '../_shared/http/errors.ts';
import {
  corsPreflightResponse,
  exceptionResponse,
  jsonResponse,
} from '../_shared/http/responses.ts';
import { validateCreateMemoryRequest } from './validation.ts';
import { assertAssetOwnership, verifyAssetExists } from './assets.ts';
import { buildMemoryInsertRow, buildProcessingMessage, resolveSource } from './build.ts';
import { enqueueProcessingMessage, type QueueSender } from './queue.ts';

const QUEUE_NAME = Deno.env.get('MEMORY_QUEUE_NAME') ?? 'memory-processing';

// These are auto-injected by `supabase functions serve` / the hosted runtime.
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

// Unique-violation SQLSTATE for the (user_id, idempotency_key) constraint.
const UNIQUE_VIOLATION = '23505';

// deno-lint-ignore no-explicit-any
type AnyClient = any;

/** pgmq-backed queue sender (producers use pgmq.send, per state §7.2). */
function makeQueueSender(serviceClient: AnyClient): QueueSender {
  return {
    async send(queueName, message) {
      // pgmq.send(queue_name text, msg jsonb, delay int default 0).
      // Requires the `pgmq` schema to be reachable by PostgREST (exposed
      // schema) or an equivalent public wrapper. See README.
      const { error } = await serviceClient
        .schema('pgmq')
        .rpc('send', { queue_name: queueName, msg: message });
      return { error };
    },
  };
}

async function findExistingByIdempotency(
  serviceClient: AnyClient,
  userId: string,
  idempotencyKey: string,
): Promise<{ id: string; status: MemoryStatus } | null> {
  const { data, error } = await serviceClient
    .from('memories')
    .select('id, status')
    .eq('user_id', userId)
    .eq('idempotency_key', idempotencyKey)
    .maybeSingle();
  if (error) {
    throw new ApiErrorException('INTERNAL_ERROR', 'Failed to check idempotency.');
  }
  return data ?? null;
}

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return corsPreflightResponse();
  if (req.method !== 'POST') {
    return jsonResponse(
      { error: { code: 'INVALID_REQUEST', message: 'Method not allowed. Use POST.', retryable: false } },
      405,
    );
  }

  // 1. Authenticate — identity comes ONLY from the verified token.
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { userId } = await authenticateRequest(req.headers.get('Authorization'), {
    getUser: (token: string) => userClient.auth.getUser(token),
  });

  // 2. Parse + validate body.
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ApiErrorException('INVALID_REQUEST', 'Request body must be valid JSON.');
  }
  const request = validateCreateMemoryRequest(body);

  // 3. Resolve source type + canonical URL (no network fetch).
  const resolved = resolveSource(request);

  // Service-role client for privileged DB/storage/queue operations.
  const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 4. Verify asset ownership + existence when an assetPath is provided.
  if (request.assetPath) {
    const parsed = assertAssetOwnership(request.assetPath, userId);
    const storage = serviceClient.storage.from(MEMORY_ASSETS_BUCKET);
    await verifyAssetExists(parsed, {
      list: (prefix: string, options: { search?: string; limit?: number }) =>
        storage.list(prefix, options),
    });
  }

  // 5. Idempotency — return the existing memory unchanged on a repeat key.
  const existing = await findExistingByIdempotency(serviceClient, userId, request.idempotencyKey);
  if (existing) {
    const response: CreateMemoryResponse = {
      memoryId: existing.id,
      status: existing.status,
      duplicateOfMemoryId: existing.id,
    };
    return jsonResponse(response, 200);
  }

  // 6. Insert the memory row (status = queued).
  const memoryId = request.memoryId ?? crypto.randomUUID();
  const row = buildMemoryInsertRow({ request, userId, memoryId, resolved });

  const { data: inserted, error: insertError } = await serviceClient
    .from('memories')
    .insert(row)
    .select('id, status')
    .single();

  if (insertError) {
    // Race on the unique (user_id, idempotency_key) key → treat as duplicate.
    if ((insertError as { code?: string }).code === UNIQUE_VIOLATION) {
      const raced = await findExistingByIdempotency(serviceClient, userId, request.idempotencyKey);
      if (raced) {
        return jsonResponse(
          { memoryId: raced.id, status: raced.status, duplicateOfMemoryId: raced.id } satisfies CreateMemoryResponse,
          200,
        );
      }
    }
    throw new ApiErrorException('INTERNAL_ERROR', 'Failed to create the memory.');
  }

  // 7. Enqueue for durable async processing. If the queue is unavailable,
  //    delete the just-created row so a retry can cleanly recreate + enqueue.
  const message = buildProcessingMessage(inserted.id, userId, 1);
  try {
    await enqueueProcessingMessage(makeQueueSender(serviceClient), QUEUE_NAME, message);
  } catch (queueErr) {
    await serviceClient.from('memories').delete().eq('id', inserted.id).eq('user_id', userId);
    throw queueErr;
  }

  // 8. Return quickly.
  const response: CreateMemoryResponse = { memoryId: inserted.id, status: 'queued' };
  return jsonResponse(response, 200);
}

Deno.serve(async (req: Request): Promise<Response> => {
  try {
    return await handle(req);
  } catch (err) {
    if (!(err instanceof ApiErrorException)) {
      // Log identifiers/shape only, never tokens or bodies (brief §12).
      console.error('ingest-memory unhandled error:', (err as Error)?.message);
    }
    return exceptionResponse(err);
  }
});
