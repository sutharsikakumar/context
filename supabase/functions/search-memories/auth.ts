/**
 * LOCAL / TEMPORARY authentication helper.
 *
 * Minimal local equivalent of the shared `_shared/auth` module (built
 * concurrently by Agent 2). At integration the orchestrator should swap this for
 * the shared helper. The user id is ALWAYS derived from the verified access
 * token — never from the request body (brief §12).
 *
 * The bearer-token parsing is pure and tested. `authenticateRequest` takes a
 * Supabase-auth-like client so it has no Deno-only dependency.
 */

/** Extract a bearer token from an Authorization header value. */
export function parseBearerToken(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token === '' ? null : token;
}

/** Minimal subset of `supabaseClient.auth` used for verification. */
export interface AuthVerifier {
  getUser(token: string): Promise<{ data: { user: { id: string } | null }; error: unknown }>;
}

export interface AuthOutcome {
  ok: boolean;
  userId?: string;
  message?: string;
}

/**
 * Verify the request's access token and return the authenticated user id.
 * Returns `{ ok: false }` (never throws) on any auth failure.
 */
export async function authenticateRequest(
  authHeader: string | null,
  verifier: AuthVerifier,
): Promise<AuthOutcome> {
  const token = parseBearerToken(authHeader);
  if (!token) return { ok: false, message: 'Missing or malformed Authorization header' };
  try {
    const { data, error } = await verifier.getUser(token);
    if (error || !data.user) return { ok: false, message: 'Invalid or expired access token' };
    return { ok: true, userId: data.user.id };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'Authentication failed' };
  }
}
