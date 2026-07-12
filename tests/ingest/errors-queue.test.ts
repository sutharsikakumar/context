import { describe, it, expect } from 'vitest';
import {
  buildApiError,
  ApiErrorException,
  ERROR_STATUS,
  ERROR_RETRYABLE,
} from '../../supabase/functions/_shared/http/errors.ts';
import {
  enqueueProcessingMessage,
  type QueueSender,
} from '../../supabase/functions/ingest-memory/queue.ts';
import { buildProcessingMessage } from '../../supabase/functions/ingest-memory/build.ts';

describe('buildApiError / ApiErrorException', () => {
  it('builds the locked ApiError shape with default retryable', () => {
    expect(buildApiError('INVALID_REQUEST', 'nope')).toEqual({
      error: { code: 'INVALID_REQUEST', message: 'nope', retryable: false },
    });
    expect(buildApiError('QUEUE_UNAVAILABLE', 'later')).toEqual({
      error: { code: 'QUEUE_UNAVAILABLE', message: 'later', retryable: true },
    });
  });

  it('maps codes to correct status + retryability', () => {
    expect(ERROR_STATUS.UNAUTHORIZED).toBe(401);
    expect(ERROR_STATUS.ASSET_NOT_OWNED).toBe(403);
    expect(ERROR_STATUS.ASSET_NOT_FOUND).toBe(404);
    expect(ERROR_STATUS.UNSUPPORTED_SOURCE).toBe(422);
    expect(ERROR_STATUS.QUEUE_UNAVAILABLE).toBe(503);
    expect(ERROR_RETRYABLE.INTERNAL_ERROR).toBe(true);
  });

  it('exception carries status and serializes to ApiError', () => {
    const ex = new ApiErrorException('ASSET_NOT_FOUND', 'gone', { details: { path: 'x' } });
    expect(ex.status).toBe(404);
    expect(ex.toApiError()).toEqual({
      error: { code: 'ASSET_NOT_FOUND', message: 'gone', retryable: false, details: { path: 'x' } },
    });
  });
});

describe('enqueueProcessingMessage', () => {
  const message = buildProcessingMessage('mem-1', 'user-1', 1);

  it('resolves when the sender succeeds', async () => {
    const sender: QueueSender = { send: async () => ({ error: null }) };
    await expect(enqueueProcessingMessage(sender, 'memory-processing', message)).resolves.toBeUndefined();
  });

  it('throws QUEUE_UNAVAILABLE when the sender returns an error', async () => {
    const sender: QueueSender = { send: async () => ({ error: { message: 'no queue' } }) };
    await expect(
      enqueueProcessingMessage(sender, 'memory-processing', message),
    ).rejects.toMatchObject({ code: 'QUEUE_UNAVAILABLE', retryable: true });
  });

  it('throws QUEUE_UNAVAILABLE when the sender throws', async () => {
    const sender: QueueSender = {
      send: async () => {
        throw new Error('connection reset');
      },
    };
    await expect(
      enqueueProcessingMessage(sender, 'memory-processing', message),
    ).rejects.toMatchObject({ code: 'QUEUE_UNAVAILABLE' });
  });
});
