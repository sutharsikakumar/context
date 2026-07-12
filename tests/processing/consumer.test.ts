import { describe, it, expect } from 'vitest';
import { consumeBatch, type QueueClient, type QueueMessage } from '../../supabase/functions/process-memory/consumer.ts';
import type { ProcessResult } from '../../supabase/functions/process-memory/pipeline.ts';
import type { MemoryProcessingMessage } from '../../supabase/functions/_shared/contracts/index.ts';

function msg(memoryId: string, msgId: number, readCt = 1): QueueMessage {
  return {
    msgId,
    readCt,
    message: { schemaVersion: '1.0', memoryId, userId: 'u', attempt: 1, enqueuedAt: '2026-07-11T00:00:00Z' },
  };
}

function fakeQueue(messages: QueueMessage[]) {
  const archived: number[] = [];
  const queue: QueueClient = {
    async read() {
      return messages;
    },
    async archive(_q, id) {
      archived.push(id);
    },
  };
  return { queue, archived };
}

function result(memoryId: string, archive: boolean, outcome: ProcessResult['outcome']): ProcessResult {
  return { outcome, memoryId, archive, attempt: 1 };
}

describe('consumeBatch', () => {
  it('archives messages with a terminal outcome', async () => {
    const { queue, archived } = fakeQueue([msg('a', 1), msg('b', 2)]);
    const summary = await consumeBatch(
      queue,
      async (m: MemoryProcessingMessage) => result(m.memoryId, true, 'ready'),
      { queueName: 'q' },
    );
    expect(summary.processed).toBe(2);
    expect(summary.archived).toBe(2);
    expect(archived).toEqual([1, 2]);
  });

  it('leaves retryable messages for redelivery', async () => {
    const { queue, archived } = fakeQueue([msg('a', 1)]);
    const summary = await consumeBatch(
      queue,
      async (m: MemoryProcessingMessage) => result(m.memoryId, false, 'retry'),
      { queueName: 'q' },
    );
    expect(summary.retried).toBe(1);
    expect(summary.archived).toBe(0);
    expect(archived).toEqual([]);
  });

  it('force-archives poison messages beyond maxReadCount', async () => {
    const { queue, archived } = fakeQueue([msg('a', 1, 10)]);
    let called = false;
    const summary = await consumeBatch(
      queue,
      async (m: MemoryProcessingMessage) => {
        called = true;
        return result(m.memoryId, false, 'retry');
      },
      { queueName: 'q', maxReadCount: 5 },
    );
    expect(called).toBe(false);
    expect(summary.archived).toBe(1);
    expect(archived).toEqual([1]);
  });

  it('treats an unexpected throw as a retry (message left for redelivery)', async () => {
    const { queue, archived } = fakeQueue([msg('a', 1)]);
    const summary = await consumeBatch(
      queue,
      async () => {
        throw new Error('boom');
      },
      { queueName: 'q' },
    );
    expect(summary.retried).toBe(1);
    expect(summary.results[0].outcome).toBe('retry');
    expect(archived).toEqual([]);
  });
});
