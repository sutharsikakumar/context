/**
 * Pure mapping from a `SubmitFeedbackRequest` to the argument object of the
 * `record_feedback` Postgres RPC. Kept out of `memories.ts` (which imports the
 * supabase client and thus react-native) so the mapping is unit-testable in
 * node without any native imports.
 *
 * Contract note (brief §11 / DB migration): the server forces the user scope
 * for authenticated callers, but `p_user_id` has NO SQL default, so it must be
 * passed. The idempotency key belongs in `p_idempotency_key` — never the
 * payload — so the DB can de-duplicate replays on (user_id, idempotency_key).
 */

import type { SubmitFeedbackRequest } from '@shared/contracts';

export interface RecordFeedbackArgs {
  p_user_id: string;
  p_event_type: string;
  p_memory_id: string | null;
  p_belief_id: string | null;
  p_payload: Record<string, unknown>;
  p_idempotency_key: string | null;
}

/** Builds the `record_feedback` RPC args for the given caller + request. */
export function buildRecordFeedbackArgs(
  userId: string,
  input: SubmitFeedbackRequest,
): RecordFeedbackArgs {
  return {
    p_user_id: userId,
    p_event_type: input.eventType,
    p_memory_id: input.memoryId ?? null,
    p_belief_id: input.beliefId ?? null,
    p_payload: input.payload ?? {},
    p_idempotency_key: input.idempotencyKey ?? null,
  };
}
