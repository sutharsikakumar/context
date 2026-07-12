/**
 * LOCAL / TEMPORARY HTTP helpers.
 *
 * Minimal local equivalent of the shared `_shared/http` module (built
 * concurrently by Agent 2). At integration the orchestrator should swap these
 * for the shared helpers so error/response/CORS shapes are identical across all
 * Edge Functions. Kept dependency-free and free of Deno-only globals so the
 * pure parts are testable.
 */

import type { ApiError, ApiErrorCode } from '../_shared/contracts/index.ts';

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', ...CORS_HEADERS };

/** Map API error codes to HTTP status codes. */
export function statusForCode(code: ApiErrorCode | string): number {
  switch (code) {
    case 'UNAUTHORIZED':
      return 401;
    case 'INVALID_REQUEST':
      return 400;
    case 'ASSET_NOT_FOUND':
      return 404;
    case 'ASSET_NOT_OWNED':
      return 403;
    case 'UNSUPPORTED_SOURCE':
      return 422;
    case 'QUEUE_UNAVAILABLE':
      return 503;
    case 'INTERNAL_ERROR':
    default:
      return 500;
  }
}

export function buildApiError(
  code: ApiErrorCode | string,
  message: string,
  retryable = false,
  details?: Record<string, unknown>,
): ApiError {
  const error: ApiError['error'] = { code, message, retryable };
  if (details) error.details = details;
  return { error };
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

export function errorResponse(
  code: ApiErrorCode | string,
  message: string,
  retryable = false,
  details?: Record<string, unknown>,
): Response {
  return jsonResponse(buildApiError(code, message, retryable, details), statusForCode(code));
}
