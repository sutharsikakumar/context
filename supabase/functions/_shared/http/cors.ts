/**
 * Shared CORS headers for the ingest-memory Edge Function.
 *
 * Pure data — safe to import from vitest and Deno. The MVP allows any origin
 * because requests are authenticated by bearer token (not by cookie/origin),
 * so CORS is not the trust boundary here.
 */
export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
