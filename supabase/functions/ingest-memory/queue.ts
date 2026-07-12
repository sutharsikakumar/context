/**
 * Queue enqueue helper. The transport (pgmq via supabase-js) is injected as a
 * `QueueSender` so this module stays pure/testable. The Deno handler supplies
 * the real pgmq-backed sender.
 */
import type { MemoryProcessingMessage } from '../_shared/contracts/index.ts';
import { ApiErrorException } from '../_shared/http/errors.ts';

export interface QueueSender {
  send(
    queueName: string,
    message: MemoryProcessingMessage,
  ): Promise<{ error: unknown | null }>;
}

/**
 * Enqueue the processing message. Throws `QUEUE_UNAVAILABLE` (retryable) when
 * the send fails so the caller can compensate (e.g. delete the fresh row).
 */
export async function enqueueProcessingMessage(
  sender: QueueSender,
  queueName: string,
  message: MemoryProcessingMessage,
): Promise<void> {
  let result: { error: unknown | null };
  try {
    result = await sender.send(queueName, message);
  } catch {
    throw new ApiErrorException(
      'QUEUE_UNAVAILABLE',
      'Failed to enqueue the memory for processing.',
    );
  }
  if (result.error) {
    throw new ApiErrorException(
      'QUEUE_UNAVAILABLE',
      'Failed to enqueue the memory for processing.',
    );
  }
}
