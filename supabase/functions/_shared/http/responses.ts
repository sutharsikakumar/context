/**
 * HTTP `Response` builders for Edge Functions.
 *
 * Uses the web-standard `Response`/`JSON`, available in both Deno and the
 * vitest (Node >= 18) runtime, so these helpers can be smoke-tested too.
 */
import type { ApiErrorCode } from '../contracts/index.ts';
import { CORS_HEADERS } from './cors.ts';
import {
  ApiErrorException,
  buildApiError,
  ERROR_STATUS,
  type ApiErrorOptions,
} from './errors.ts';

const JSON_HEADERS = {
  ...CORS_HEADERS,
  'Content-Type': 'application/json; charset=utf-8',
};

/** JSON success response with CORS headers. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/** Preflight response. */
export function corsPreflightResponse(): Response {
  return new Response('ok', { status: 200, headers: CORS_HEADERS });
}

/** Error response built from a locked code. */
export function errorResponse(
  code: ApiErrorCode,
  message: string,
  options: ApiErrorOptions = {},
): Response {
  return jsonResponse(buildApiError(code, message, options), ERROR_STATUS[code]);
}

/** Convert any thrown value into a safe JSON error response. */
export function exceptionResponse(err: unknown): Response {
  if (err instanceof ApiErrorException) {
    return jsonResponse(err.toApiError(), err.status);
  }
  // Never leak internal error details to the client.
  return errorResponse('INTERNAL_ERROR', 'An unexpected error occurred.');
}
