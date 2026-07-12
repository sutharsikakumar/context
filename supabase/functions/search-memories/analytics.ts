/**
 * Search analytics recording.
 *
 * The payload builder is pure and tested. The recorder writes one
 * `feedback_events`-compatible row (event_type `memory_search_submitted`) scoped
 * to the authenticated user. No secrets, tokens, embeddings, or raw storage
 * paths are ever recorded.
 */

import type { NormalizedSearchRequest } from './validation.ts';

/** Max characters of the query text retained for analytics. */
export const ANALYTICS_QUERY_MAX_CHARS = 120;

export interface SearchAnalyticsPayload {
  /** Truncated query text (user's own data, scoped to their user_id). */
  query: string;
  queryLength: number;
  queryTruncated: boolean;
  resultCount: number;
  /** Top result score, rounded; null when there were no results. */
  topScore: number | null;
  limit: number;
  /** Which filter dimensions were used, as booleans only (no raw values). */
  filtersUsed: {
    contentTypes: boolean;
    sourceTypes: boolean;
    createdAfter: boolean;
    createdBefore: boolean;
    geo: boolean;
  };
  embeddingModel: string;
  /** Whether the deterministic fake embedding provider was used. */
  embeddingFake: boolean;
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/**
 * Build the sanitized analytics payload. Never include secrets, tokens, the
 * embedding vector, or full storage paths.
 */
export function buildSearchAnalyticsPayload(input: {
  request: NormalizedSearchRequest;
  resultCount: number;
  topScore: number | null;
  embeddingModel: string;
  embeddingFake: boolean;
}): SearchAnalyticsPayload {
  const { request, resultCount, topScore, embeddingModel, embeddingFake } = input;
  const rawQuery = request.query;
  const truncated = rawQuery.length > ANALYTICS_QUERY_MAX_CHARS;
  const f = request.filters;
  return {
    query: truncated ? rawQuery.slice(0, ANALYTICS_QUERY_MAX_CHARS) : rawQuery,
    queryLength: rawQuery.length,
    queryTruncated: truncated,
    resultCount,
    topScore: topScore === null ? null : round4(topScore),
    limit: request.limit,
    filtersUsed: {
      contentTypes: (f.contentTypes?.length ?? 0) > 0,
      sourceTypes: (f.sourceTypes?.length ?? 0) > 0,
      createdAfter: f.createdAfter !== null,
      createdBefore: f.createdBefore !== null,
      geo: f.latitude !== null && f.longitude !== null && f.radiusKm !== null,
    },
    embeddingModel,
    embeddingFake,
  };
}

/** Minimal insert client interface (a supabase-js query builder subset). */
export interface FeedbackInsertClient {
  from(table: string): {
    insert(row: Record<string, unknown>): Promise<{ error: { message: string } | null }>;
  };
}

/**
 * Best-effort insert of a search-analytics feedback event. Never throws; a
 * failure to record analytics must not fail the search request.
 */
export async function recordSearchAnalytics(
  client: FeedbackInsertClient,
  userId: string,
  payload: SearchAnalyticsPayload,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await client.from('feedback_events').insert({
      user_id: userId,
      event_type: 'memory_search_submitted',
      payload,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
