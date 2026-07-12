/**
 * Thin typed client for the memory Edge Functions. Uses raw fetch (not
 * supabase.functions.invoke) so the locked `ApiError` body is surfaced verbatim
 * on non-2xx responses.
 */

import type { ApiError } from '@shared/contracts';
import { functionsBaseUrl, requireAccessToken, supabase } from '@/services/supabase';

/** Error thrown by Edge Function calls, carrying the structured API error. */
export class MemoryApiError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(status: number, apiError: ApiError['error']) {
    super(apiError.message);
    this.name = 'MemoryApiError';
    this.status = status;
    this.code = apiError.code;
    this.retryable = apiError.retryable;
    this.details = apiError.details;
  }
}

function isApiError(body: unknown): body is ApiError {
  return (
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    typeof (body as ApiError).error?.code === 'string'
  );
}

/**
 * POSTs a JSON body to `${functionsBaseUrl}/${fnName}` with the caller's access
 * token and the anon apikey, returning the parsed JSON response.
 * Throws `MemoryApiError` on any non-2xx or structured error body.
 */
export async function invokeEdgeFunction<TResponse>(
  fnName: string,
  body: unknown,
): Promise<TResponse> {
  const accessToken = await requireAccessToken();
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

  let response: Response;
  try {
    response = await fetch(`${functionsBaseUrl}/${fnName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    // Network-level failure — retryable.
    throw new MemoryApiError(0, {
      code: 'NETWORK_ERROR',
      message: (err as Error).message || 'Network request failed',
      retryable: true,
    });
  }

  let parsed: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (isApiError(parsed)) {
      throw new MemoryApiError(response.status, parsed.error);
    }
    throw new MemoryApiError(response.status, {
      code: 'INTERNAL_ERROR',
      message: `Edge function ${fnName} failed with status ${response.status}`,
      retryable: response.status >= 500,
    });
  }

  if (isApiError(parsed)) {
    throw new MemoryApiError(response.status, parsed.error);
  }

  return parsed as TResponse;
}

/** Re-export for callers that only need the storage client. */
export { supabase };
