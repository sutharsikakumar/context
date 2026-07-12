/**
 * pgmq queue consumer loop (brief §8, state §7.2).
 *
 * Reads messages from `memory-processing` with a visibility timeout, hands each
 * to the pipeline, and archives on a terminal outcome. Retryable outcomes leave
 * the message invisible until the VT lapses, so pgmq redelivers it. The queue
 * transport is injected as `QueueClient` so this module is unit-testable without
 * a database.
 */

import type { MemoryProcessingMessage } from '../_shared/contracts/index.ts';
import type { ProcessResult } from './pipeline.ts';

/** One message as returned by pgmq.read (msg_id + read_ct + payload). */
export interface QueueMessage {
  msgId: number;
  readCt: number;
  message: MemoryProcessingMessage;
}

export interface QueueClient {
  /** pgmq.read(queue, vt_seconds, qty) → visible messages. */
  read(queueName: string, vtSeconds: number, qty: number): Promise<QueueMessage[]>;
  /** pgmq.archive(queue, msg_id) → move to the archive table. */
  archive(queueName: string, msgId: number): Promise<void>;
}

export interface ConsumerOptions {
  queueName: string;
  /** Visibility timeout (seconds) while a message is being processed. */
  visibilityTimeoutSeconds?: number;
  /** Messages to claim per read. */
  batchSize?: number;
  /** Max read attempts before force-archiving a poison message. */
  maxReadCount?: number;
  /**
   * Called before a poison message is archived so the memory row is not left
   * stranded in a non-terminal status (marks it failed with a user-safe code).
   */
  markPoisoned?: (memoryId: string) => Promise<void>;
}

export interface ConsumerRunResult {
  processed: number;
  archived: number;
  retried: number;
  results: ProcessResult[];
}

/**
 * Drain one batch from the queue. Returns per-message outcomes. Designed to be
 * invoked on a schedule (each invocation processes one batch and returns).
 */
export async function consumeBatch(
  queue: QueueClient,
  process: (message: MemoryProcessingMessage) => Promise<ProcessResult>,
  opts: ConsumerOptions,
): Promise<ConsumerRunResult> {
  const vt = opts.visibilityTimeoutSeconds ?? 60;
  const qty = opts.batchSize ?? 5;
  const maxReadCount = opts.maxReadCount ?? 5;

  const messages = await queue.read(opts.queueName, vt, qty);
  const result: ConsumerRunResult = { processed: 0, archived: 0, retried: 0, results: [] };

  for (const m of messages) {
    result.processed += 1;
    // Poison-message guard: if pgmq has redelivered this too many times, force
    // archive so it stops blocking the queue (dead-letter behaviour). Mark the
    // memory failed first so it does not stay stranded in queued/processing.
    if (m.readCt > maxReadCount) {
      try {
        await opts.markPoisoned?.(m.message.memoryId);
      } catch {
        // Archiving still proceeds; a stranded status is recoverable later,
        // a queue blocked by a poison message is not.
      }
      await queue.archive(opts.queueName, m.msgId);
      result.archived += 1;
      continue;
    }

    let outcome: ProcessResult;
    try {
      outcome = await process(m.message);
    } catch (err) {
      // The pipeline is designed not to throw, but guard anyway: leave the
      // message for redelivery.
      result.retried += 1;
      result.results.push({
        outcome: 'retry',
        memoryId: m.message.memoryId,
        archive: false,
        attempt: m.message.attempt,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    result.results.push(outcome);
    if (outcome.archive) {
      await queue.archive(opts.queueName, m.msgId);
      result.archived += 1;
    } else {
      result.retried += 1;
    }
  }

  return result;
}
