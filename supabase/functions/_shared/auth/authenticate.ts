/**
 * Token verification against Supabase Auth.
 *
 * Dependency-injected: it takes a minimal "auth client" interface rather than
 * importing `@supabase/supabase-js` directly, so the logic (error mapping,
 * user-id derivation) is unit-testable in vitest with a fake client and the
 * pure modules stay free of Deno-only / npm imports.
 *
 * SECURITY: the authenticated user id returned here is the ONLY trusted source
 * of identity. Never trust a `userId` supplied in the request body (brief §12).
 */
import { ApiErrorException } from '../http/errors.ts';
import { extractBearerToken } from './token.ts';

export interface AuthUser {
  id: string;
  email?: string;
}

/** The slice of the Supabase auth API we depend on. */
export interface AuthClient {
  getUser(
    token: string,
  ): Promise<{ data: { user: AuthUser | null }; error: unknown | null }>;
}

export interface AuthenticatedContext {
  userId: string;
  token: string;
  user: AuthUser;
}

/**
 * Verify the request's bearer token and return the authenticated context.
 * Throws `ApiErrorException('UNAUTHORIZED')` when the header is missing, the
 * token is malformed, or Supabase rejects it.
 */
export async function authenticateRequest(
  authorizationHeader: string | null | undefined,
  authClient: AuthClient,
): Promise<AuthenticatedContext> {
  const token = extractBearerToken(authorizationHeader);
  if (!token) {
    throw new ApiErrorException(
      'UNAUTHORIZED',
      'Missing or malformed Authorization bearer token.',
    );
  }

  let result: Awaited<ReturnType<AuthClient['getUser']>>;
  try {
    result = await authClient.getUser(token);
  } catch {
    // A transport error verifying the token is treated as unauthorized rather
    // than leaking internals; the client should re-authenticate.
    throw new ApiErrorException('UNAUTHORIZED', 'Could not verify access token.');
  }

  if (result.error || !result.data.user) {
    throw new ApiErrorException('UNAUTHORIZED', 'Invalid or expired access token.');
  }

  return { userId: result.data.user.id, token, user: result.data.user };
}
