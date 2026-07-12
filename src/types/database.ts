/**
 * MINIMAL HAND-WRITTEN DATABASE ROW TYPES.
 *
 * ⚠️ TEMPORARY — to be REPLACED by generated types at integration time via:
 *     npm run db:types   # supabase gen types typescript --local > src/types/database.ts
 *
 * The generated file will overwrite this module with the full `Database` type.
 * Until the local Supabase stack is available, this hand-written subset covers
 * exactly the columns the frontend service layer reads/writes. Keep it aligned
 * with `supabase/migrations/**` (Agent 1) and the locked shared contracts.
 *
 * Only user-owned tables the client touches directly under RLS are modeled:
 *   - memories            (select via listMemories/getMemory; realtime)
 *   - feedback_events     (insert via submitMemoryFeedback / analytics)
 *   - memory_topics       (read to build card topics when not denormalized)
 * The client never writes `status`, never touches pgmq, and reads embeddings
 * only through the search Edge Function.
 */

import type {
  ContentType,
  MemorySourceChannel,
  MemorySourceType,
  MemoryStatus,
  ProfileBeliefStatus,
 FeedbackEventType, MemoryExtraction } from '@shared/contracts';

/** Row shape of `public.memories`. Nullable columns mirror the DB defaults. */
export interface MemoryRow {
  id: string;
  user_id: string;
  source_type: MemorySourceType;
  source_channel: MemorySourceChannel;
  source_url: string | null;
  canonical_url: string | null;
  raw_text: string | null;
  asset_path: string | null;
  mime_type: string | null;
  original_filename: string | null;
  content_hash: string | null;
  idempotency_key: string;
  status: MemoryStatus;
  content_type: ContentType | null;
  title: string | null;
  summary: string | null;
  normalized_text: string | null;
  extraction: MemoryExtraction | null;
  capture_context: Record<string, unknown> | null;
  overall_confidence: number | null;
  needs_review: boolean | null;
  failure_code: string | null;
  failure_message: string | null;
  processing_attempts: number | null;
  client_created_at: string | null;
  created_at: string;
  updated_at: string;
  processed_at: string | null;
}

/** Row shape of `public.memory_topics`. */
export interface MemoryTopicRow {
  id: string;
  memory_id: string;
  user_id: string;
  label: string;
  normalized_label: string;
  confidence: number;
  topic_type: string | null;
  created_at: string;
}

/** Insert shape for `public.feedback_events` (id/created_at are DB-defaulted). */
export interface FeedbackEventInsert {
  user_id: string;
  memory_id?: string | null;
  belief_id?: string | null;
  event_type: FeedbackEventType | string;
  payload?: Record<string, unknown>;
}

/** Row shape of `public.feedback_events`. */
export interface FeedbackEventRow extends Required<Omit<FeedbackEventInsert, 'payload'>> {
  id: string;
  payload: Record<string, unknown>;
  created_at: string;
}

/**
 * Row shape of `public.profile_beliefs` (read-only under RLS). Only the columns
 * the client surfaces are modeled; the promotion engine owns the rest.
 */
export interface ProfileBeliefRow {
  id: string;
  user_id: string;
  facet: string;
  attribute: string;
  confidence: number;
  status: ProfileBeliefStatus;
  supporting_evidence_count: number;
  last_observed_at: string | null;
}
