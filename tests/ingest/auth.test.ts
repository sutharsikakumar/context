import { describe, it, expect } from 'vitest';
import { extractBearerToken } from '../../supabase/functions/_shared/auth/token.ts';
import {
  authenticateRequest,
  type AuthClient,
} from '../../supabase/functions/_shared/auth/authenticate.ts';
import { ApiErrorException } from '../../supabase/functions/_shared/http/errors.ts';

describe('extractBearerToken', () => {
  it('extracts a well-formed token (case-insensitive scheme)', () => {
    expect(extractBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(extractBearerToken('bearer   xyz')).toBe('xyz');
  });

  it('returns null for missing/malformed headers', () => {
    expect(extractBearerToken(null)).toBeNull();
    expect(extractBearerToken('')).toBeNull();
    expect(extractBearerToken('Basic abc')).toBeNull();
    expect(extractBearerToken('Bearer ')).toBeNull();
  });
});

describe('authenticateRequest', () => {
  const okClient: AuthClient = {
    getUser: async (token) => ({
      data: { user: token === 'good' ? { id: 'user-1', email: 'a@b.com' } : null },
      error: token === 'good' ? null : { message: 'bad token' },
    }),
  };

  it('returns the authenticated userId for a valid token', async () => {
    const ctx = await authenticateRequest('Bearer good', okClient);
    expect(ctx.userId).toBe('user-1');
    expect(ctx.token).toBe('good');
  });

  it('throws UNAUTHORIZED when the header is missing', async () => {
    await expect(authenticateRequest(null, okClient)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('throws UNAUTHORIZED when Supabase rejects the token', async () => {
    await expect(authenticateRequest('Bearer bad', okClient)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('throws UNAUTHORIZED (not a leak) when the auth client transport fails', async () => {
    const throwingClient: AuthClient = {
      getUser: async () => {
        throw new Error('network down');
      },
    };
    const err = await authenticateRequest('Bearer good', throwingClient).catch((e) => e);
    expect(err).toBeInstanceOf(ApiErrorException);
    expect(err.code).toBe('UNAUTHORIZED');
  });
});
