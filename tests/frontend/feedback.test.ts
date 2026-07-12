import { describe, it, expect } from 'vitest';
import { buildRecordFeedbackArgs } from '../../src/services/memory/feedback.ts';
import type { SubmitFeedbackRequest } from '../../shared/contracts/index.ts';

describe('buildRecordFeedbackArgs — record_feedback RPC mapping (M-4)', () => {
  it('passes the caller user id as p_user_id (no SQL default)', () => {
    const args = buildRecordFeedbackArgs('user-123', { eventType: 'memory_opened' });
    expect(args.p_user_id).toBe('user-123');
    expect(args.p_event_type).toBe('memory_opened');
  });

  it('routes the idempotency key to p_idempotency_key, NOT the payload', () => {
    const input: SubmitFeedbackRequest = {
      eventType: 'profile_confirmed',
      beliefId: 'belief-9',
      idempotencyKey: 'idem-abc',
      payload: { note: 'yes' },
    };
    const args = buildRecordFeedbackArgs('u1', input);
    expect(args.p_idempotency_key).toBe('idem-abc');
    expect(args.p_belief_id).toBe('belief-9');
    expect(args.p_payload).toEqual({ note: 'yes' });
    // Critically, the key must not leak into the payload.
    expect(args.p_payload).not.toHaveProperty('idempotencyKey');
  });

  it('defaults optional ids/payload/key to null / empty object', () => {
    const args = buildRecordFeedbackArgs('u1', { eventType: 'memory_marked_useful' });
    expect(args.p_memory_id).toBeNull();
    expect(args.p_belief_id).toBeNull();
    expect(args.p_idempotency_key).toBeNull();
    expect(args.p_payload).toEqual({});
  });

  it('maps memoryId → p_memory_id', () => {
    const args = buildRecordFeedbackArgs('u1', {
      eventType: 'saved_for_someone_else',
      memoryId: 'mem-7',
    });
    expect(args.p_memory_id).toBe('mem-7');
    expect(args.p_belief_id).toBeNull();
  });
});
