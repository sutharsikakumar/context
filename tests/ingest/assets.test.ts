import { describe, it, expect } from 'vitest';
import {
  parseAssetPath,
  assertAssetOwnership,
  verifyAssetExists,
  type StorageObjectChecker,
} from '../../supabase/functions/ingest-memory/assets.ts';
import { ApiErrorException } from '../../supabase/functions/_shared/http/errors.ts';

describe('parseAssetPath', () => {
  it('parses a valid path', () => {
    expect(parseAssetPath('user-1/mem-1/original.jpg')).toEqual({
      userId: 'user-1',
      memoryId: 'mem-1',
      objectName: 'original.jpg',
    });
  });

  it('rejects traversal, absolute, backslash and short paths', () => {
    expect(parseAssetPath('../etc/passwd')).toBeNull();
    expect(parseAssetPath('/user/mem/original.jpg')).toBeNull();
    expect(parseAssetPath('user\\mem\\original.jpg')).toBeNull();
    expect(parseAssetPath('user/mem')).toBeNull();
    expect(parseAssetPath('user//original.jpg')).toBeNull();
  });
});

describe('assertAssetOwnership', () => {
  it('passes when first segment matches the user id', () => {
    const parsed = assertAssetOwnership('user-1/mem-1/original.jpg', 'user-1');
    expect(parsed.memoryId).toBe('mem-1');
  });

  it('throws ASSET_NOT_OWNED for another user', () => {
    try {
      assertAssetOwnership('user-2/mem-1/original.jpg', 'user-1');
    } catch (e) {
      expect((e as ApiErrorException).code).toBe('ASSET_NOT_OWNED');
      return;
    }
    throw new Error('expected throw');
  });

  it('throws INVALID_REQUEST for malformed path', () => {
    try {
      assertAssetOwnership('bad', 'user-1');
    } catch (e) {
      expect((e as ApiErrorException).code).toBe('INVALID_REQUEST');
      return;
    }
    throw new Error('expected throw');
  });
});

describe('verifyAssetExists', () => {
  const parsed = { userId: 'user-1', memoryId: 'mem-1', objectName: 'original.jpg' };

  it('resolves when the object is listed', async () => {
    const storage: StorageObjectChecker = {
      list: async () => ({ data: [{ name: 'original.jpg' }], error: null }),
    };
    await expect(verifyAssetExists(parsed, storage)).resolves.toBeUndefined();
  });

  it('throws ASSET_NOT_FOUND when missing', async () => {
    const storage: StorageObjectChecker = {
      list: async () => ({ data: [], error: null }),
    };
    await expect(verifyAssetExists(parsed, storage)).rejects.toMatchObject({ code: 'ASSET_NOT_FOUND' });
  });

  it('throws INTERNAL_ERROR on storage error', async () => {
    const storage: StorageObjectChecker = {
      list: async () => ({ data: null, error: { message: 'boom' } }),
    };
    await expect(verifyAssetExists(parsed, storage)).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
  });
});
