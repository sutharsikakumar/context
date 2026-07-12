/**
 * Bearer-token extraction. Pure string parsing, unit-testable in vitest.
 *
 * The actual token verification (network call to Supabase Auth) lives in
 * `./authenticate.ts` because it needs a Supabase client; this module only
 * isolates the parsing so it can be tested without Deno APIs.
 */

/**
 * Extract a bearer token from an `Authorization` header value.
 * Returns the raw token, or `null` if the header is missing/malformed.
 * The scheme match is case-insensitive per RFC 7235.
 */
export function extractBearerToken(
  authorizationHeader: string | null | undefined,
): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}
