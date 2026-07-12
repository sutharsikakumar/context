/**
 * API error contract helpers (locked error codes from the shared contracts).
 *
 * Pure logic only — no Deno-only APIs — so this module is unit-testable in
 * vitest. `ApiErrorException` is thrown by handler helpers and mapped to an
 * HTTP response by the Deno handler in `../ingest-memory/index.ts`.
 */
import type { ApiError, ApiErrorCode } from '../contracts/index.ts';

/** Default HTTP status per locked error code. */
export const ERROR_STATUS: Record<ApiErrorCode, number> = {
  UNAUTHORIZED: 401,
  INVALID_REQUEST: 400,
  ASSET_NOT_FOUND: 404,
  ASSET_NOT_OWNED: 403,
  UNSUPPORTED_SOURCE: 422,
  QUEUE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};

/** Whether a client should retry the same request unchanged. */
export const ERROR_RETRYABLE: Record<ApiErrorCode, boolean> = {
  UNAUTHORIZED: false,
  INVALID_REQUEST: false,
  ASSET_NOT_FOUND: false,
  ASSET_NOT_OWNED: false,
  UNSUPPORTED_SOURCE: false,
  QUEUE_UNAVAILABLE: true,
  INTERNAL_ERROR: true,
};

export interface ApiErrorOptions {
  retryable?: boolean;
  details?: Record<string, unknown>;
}

/** Build the JSON body for an error response. Pure. */
export function buildApiError(
  code: ApiErrorCode,
  message: string,
  options: ApiErrorOptions = {},
): ApiError {
  const retryable = options.retryable ?? ERROR_RETRYABLE[code];
  const body: ApiError = { error: { code, message, retryable } };
  if (options.details) body.error.details = options.details;
  return body;
}

/**
 * Throwable carrying a locked error code. Handler code throws this from any
 * depth; the top-level handler converts it to an HTTP response.
 */
export class ApiErrorException extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(code: ApiErrorCode, message: string, options: ApiErrorOptions = {}) {
    super(message);
    this.name = 'ApiErrorException';
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.retryable = options.retryable ?? ERROR_RETRYABLE[code];
    this.details = options.details;
  }

  toApiError(): ApiError {
    return buildApiError(this.code, this.message, {
      retryable: this.retryable,
      details: this.details,
    });
  }
}
