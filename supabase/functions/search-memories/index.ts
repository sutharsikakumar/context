/**
 * search-memories Edge Function (Deno).
 *
 * POST /functions/v1/search-memories
 *   body: SearchMemoriesRequest  ->  SearchMemoriesResponse | ApiError
 *
 * Behavior (brief §10):
 *   1. Authenticate the user from the verified access token (never the body).
 *   2. Validate the query and filters.
 *   3. Generate a 768-dim query embedding.
 *   4. Call `search_memories_hybrid` scoped to the authenticated user.
 *   5. Load the matched memory rows (RLS-scoped) and build cards.
 *   6. Sign thumbnail URLs only for returned results.
 *   7. Transform to SearchMemoriesResponse with score + match reasons.
 *   8. Record sanitized search analytics (best effort, no secrets).
 *
 * This file is the only Deno-only module in the folder; all business logic lives
 * in importable, side-effect-free modules that are unit-tested under
 * tests/search/**. The auth/http helpers and embedding adapter are LOCAL and
 * flagged for swap to the shared `_shared/{auth,http,ai}` modules at integration.
 */

// @ts-nocheck — Deno remote import; not type-checked by the app tsc config.
import { createClient } from 'jsr:@supabase/supabase-js@2';

import {
  MEMORY_ASSETS_BUCKET,
  EMBEDDING_DIMENSIONS_DEFAULT,
  type SearchMemoriesResponse,
} from '../_shared/contracts/index.ts';
import { authenticateRequest } from './auth.ts';
import { CORS_HEADERS, errorResponse, jsonResponse } from './http.ts';
import { validateSearchRequest } from './validation.ts';
import { getQueryEmbedding, toPgVectorLiteral, DEFAULT_EMBEDDING_MODEL } from './embedding.ts';
import {
  assembleResults,
  deriveThumbnailPath,
  MEMORY_CARD_COLUMNS,
  type HybridScoreRow,
  type MemoryRow,
} from './transform.ts';
import { buildSearchAnalyticsPayload, recordSearchAnalytics } from './analytics.ts';

const SIGNED_URL_TTL_SECONDS = 3600;

function env(name: string): string | undefined {
  // deno-lint-ignore no-explicit-any
  return (globalThis as any).Deno?.env?.get(name);
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return errorResponse('INVALID_REQUEST', 'Only POST is supported', false);
  }

  const supabaseUrl = env('SUPABASE_URL');
  const anonKey = env('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) {
    return errorResponse('INTERNAL_ERROR', 'Server is not configured', true);
  }

  // User-scoped client: forwards the caller's JWT so RLS applies to every read,
  // the storage signer, and the analytics insert.
  const authHeader = req.headers.get('Authorization');
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const auth = await authenticateRequest(authHeader, userClient.auth);
  if (!auth.ok || !auth.userId) {
    return errorResponse('UNAUTHORIZED', auth.message ?? 'Unauthorized', false);
  }
  const userId = auth.userId;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return errorResponse('INVALID_REQUEST', 'Request body must be valid JSON', false);
  }

  const validated = validateSearchRequest(body);
  if (!validated.ok) {
    return errorResponse('INVALID_REQUEST', validated.error.message, false, validated.error.details);
  }
  const request = validated.value;

  // --- Embed query --------------------------------------------------------
  const dimensions = Number(env('EMBEDDING_DIMENSIONS')) || EMBEDDING_DIMENSIONS_DEFAULT;
  let embedding;
  try {
    embedding = await getQueryEmbedding(request.query, {
      provider: env('AI_PROVIDER') ?? 'fake',
      model: env('EMBEDDING_MODEL') ?? DEFAULT_EMBEDDING_MODEL,
      dimensions,
      apiKey: env('GEMINI_API_KEY'),
    });
  } catch (e) {
    // Log the detail server-side; never echo internal provider errors.
    console.error('search-memories embed error:', e instanceof Error ? e.message : String(e));
    return errorResponse('INTERNAL_ERROR', 'Failed to embed query', true);
  }

  // --- Hybrid search RPC (scoped to the authenticated user) ----------------
  const f = request.filters;
  const { data: scoreData, error: rpcError } = await userClient.rpc('search_memories_hybrid', {
    p_user_id: userId,
    p_query_text: request.query,
    p_query_embedding: toPgVectorLiteral(embedding.vector),
    p_limit: request.limit,
    p_content_types: f.contentTypes,
    p_source_types: f.sourceTypes,
    p_created_after: f.createdAfter,
    p_created_before: f.createdBefore,
    p_latitude: f.latitude,
    p_longitude: f.longitude,
    p_radius_km: f.radiusKm,
  });
  if (rpcError) {
    console.error('search-memories rpc error:', rpcError.message);
    return errorResponse('INTERNAL_ERROR', 'Search failed', true);
  }
  const scoreRows: HybridScoreRow[] = Array.isArray(scoreData) ? (scoreData as HybridScoreRow[]) : [];

  if (scoreRows.length === 0) {
    await safeRecordAnalytics(userClient, userId, request, 0, null, embedding.model, embedding.fake);
    const empty: SearchMemoriesResponse = { results: [] };
    return jsonResponse(empty);
  }

  // --- Load matched memory rows (RLS-scoped) -------------------------------
  const ids = scoreRows.map((r) => r.memory_id);
  const { data: memData, error: memError } = await userClient
    .from('memories')
    .select(MEMORY_CARD_COLUMNS)
    .in('id', ids);
  if (memError) {
    console.error('search-memories load error:', memError.message);
    return errorResponse('INTERNAL_ERROR', 'Failed to load memories', true);
  }
  const memoryRows: MemoryRow[] = Array.isArray(memData) ? (memData as MemoryRow[]) : [];

  // --- Sign thumbnails only for returned results ---------------------------
  const thumbnailUrlByMemoryId = await signThumbnails(userClient, userId, memoryRows);

  // --- Transform -----------------------------------------------------------
  const results = assembleResults({
    scoreRows,
    memoryRows,
    query: request.query,
    thumbnailUrlByMemoryId,
  });

  const topScore = results.length > 0 ? results[0].score : null;
  await safeRecordAnalytics(userClient, userId, request, results.length, topScore, embedding.model, embedding.fake);

  const response: SearchMemoriesResponse = { results };
  return jsonResponse(response);
});

/** Sign the conventional thumbnail path for each memory; skip ones without one. */
async function signThumbnails(
  client: ReturnType<typeof createClient>,
  userId: string,
  memoryRows: MemoryRow[],
): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  const pathToMemoryId = new Map<string, string>();
  const paths: string[] = [];
  for (const row of memoryRows) {
    const path = deriveThumbnailPath(userId, row.id, row.asset_path);
    pathToMemoryId.set(path, row.id);
    paths.push(path);
  }
  if (paths.length === 0) return map;
  try {
    const { data, error } = await client.storage
      .from(MEMORY_ASSETS_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    if (error || !Array.isArray(data)) return map;
    for (const entry of data) {
      if (entry && !entry.error && entry.signedUrl && entry.path) {
        const memoryId = pathToMemoryId.get(entry.path);
        if (memoryId) map[memoryId] = entry.signedUrl;
      }
    }
  } catch {
    // Signing is best-effort; results are still usable without thumbnails.
  }
  return map;
}

async function safeRecordAnalytics(
  client: ReturnType<typeof createClient>,
  userId: string,
  request: Parameters<typeof buildSearchAnalyticsPayload>[0]['request'],
  resultCount: number,
  topScore: number | null,
  embeddingModel: string,
  embeddingFake: boolean,
): Promise<void> {
  const payload = buildSearchAnalyticsPayload({ request, resultCount, topScore, embeddingModel, embeddingFake });
  await recordSearchAnalytics(client, userId, payload);
}
