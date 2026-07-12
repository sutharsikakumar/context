import { describe, it, expect } from 'vitest';
import { validateCreateMemoryRequest } from '../../supabase/functions/ingest-memory/validation.ts';
import { ApiErrorException } from '../../supabase/functions/_shared/http/errors.ts';

const base = {
  sourceType: 'text',
  sourceChannel: 'app_upload',
  idempotencyKey: 'idem-123',
  rawText: 'hello',
};

function expectInvalid(body: unknown): ApiErrorException {
  try {
    validateCreateMemoryRequest(body);
  } catch (e) {
    expect(e).toBeInstanceOf(ApiErrorException);
    return e as ApiErrorException;
  }
  throw new Error('expected validation to throw');
}

describe('validateCreateMemoryRequest - happy path', () => {
  it('accepts a minimal text request', () => {
    const v = validateCreateMemoryRequest(base);
    expect(v.sourceType).toBe('text');
    expect(v.rawText).toBe('hello');
    expect(v.idempotencyKey).toBe('idem-123');
  });

  it('accepts a url request and passes through capture context', () => {
    const v = validateCreateMemoryRequest({
      sourceType: 'web_url',
      sourceChannel: 'browser_extension',
      idempotencyKey: 'k',
      sourceUrl: 'https://example.com/a',
      captureContext: { timezone: 'UTC', latitude: 37.7, longitude: -122.4 },
    });
    expect(v.sourceUrl).toBe('https://example.com/a');
    expect(v.captureContext?.latitude).toBe(37.7);
  });

  it('accepts a valid asset path with matching memoryId', () => {
    const v = validateCreateMemoryRequest({
      sourceType: 'image',
      sourceChannel: 'app_upload',
      idempotencyKey: 'k',
      memoryId: '11111111-1111-4111-8111-111111111111',
      assetPath: 'user-1/mem-1/original.jpg',
    });
    expect(v.assetPath).toBe('user-1/mem-1/original.jpg');
  });
});

describe('validateCreateMemoryRequest - rejects', () => {
  it('non-object body', () => {
    expect(expectInvalid(null).code).toBe('INVALID_REQUEST');
    expect(expectInvalid('str').code).toBe('INVALID_REQUEST');
    expect(expectInvalid([]).code).toBe('INVALID_REQUEST');
  });

  it('invalid sourceType / sourceChannel enums', () => {
    expect(expectInvalid({ ...base, sourceType: 'bogus' }).code).toBe('INVALID_REQUEST');
    expect(expectInvalid({ ...base, sourceChannel: 'bogus' }).code).toBe('INVALID_REQUEST');
  });

  it('missing idempotencyKey', () => {
    const { idempotencyKey, ...rest } = base;
    void idempotencyKey;
    expect(expectInvalid(rest).code).toBe('INVALID_REQUEST');
  });

  it('no content source at all', () => {
    expect(
      expectInvalid({ sourceType: 'text', sourceChannel: 'app_upload', idempotencyKey: 'k' }).code,
    ).toBe('INVALID_REQUEST');
  });

  it('malformed memoryId', () => {
    expect(expectInvalid({ ...base, memoryId: 'not-a-uuid' }).code).toBe('INVALID_REQUEST');
  });

  it('malformed assetPath', () => {
    expect(
      expectInvalid({ ...base, rawText: undefined, assetPath: 'onlyonesegment' }).code,
    ).toBe('INVALID_REQUEST');
    expect(
      expectInvalid({ ...base, rawText: undefined, assetPath: 'user/../etc/passwd' }).code,
    ).toBe('INVALID_REQUEST');
  });

  it('out-of-range latitude', () => {
    expect(
      expectInvalid({ ...base, captureContext: { latitude: 200 } }).code,
    ).toBe('INVALID_REQUEST');
  });

  it('invalid clientCreatedAt', () => {
    expect(expectInvalid({ ...base, clientCreatedAt: 'yesterday' }).code).toBe('INVALID_REQUEST');
  });

  it('does not read userId from the body (ignored silently)', () => {
    const v = validateCreateMemoryRequest({ ...base, userId: 'attacker-supplied' } as never);
    expect((v as unknown as Record<string, unknown>).userId).toBeUndefined();
  });
});
