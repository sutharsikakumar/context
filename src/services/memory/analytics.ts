/**
 * Minimal Postgres-backed analytics. The brief (§11) requires the frontend to
 * emit usage events; with no dedicated analytics system present, we record them
 * into `feedback_events` (event_type is a free-text column, so analytics names
 * coexist with the user-feedback enum). Analytics must never crash the app —
 * every failure is swallowed and logged.
 */

import { supabase, requireUserId } from '@/services/supabase';
import type { FeedbackEventInsert } from '@/types/database';

/** Analytics event names required by brief §11. */
export const ANALYTICS_EVENTS = [
  'memory_ingest_started',
  'memory_ingest_succeeded',
  'memory_ingest_failed',
  'memory_processing_ready',
  'memory_search_submitted',
  'memory_search_result_selected',
  'memory_feedback_submitted',
] as const;
export type AnalyticsEvent = (typeof ANALYTICS_EVENTS)[number];

export interface AnalyticsPayload {
  memoryId?: string;
  [key: string]: unknown;
}

/**
 * Records an analytics event. Never throws — returns true on success, false on
 * any failure (offline, unauthenticated, RLS). Callers should not await this in
 * a way that blocks UX.
 */
export async function recordAnalyticsEvent(
  event: AnalyticsEvent,
  payload: AnalyticsPayload = {},
): Promise<boolean> {
  try {
    const userId = await requireUserId();
    const { memoryId, ...rest } = payload;
    const row: FeedbackEventInsert = {
      user_id: userId,
      memory_id: memoryId ?? null,
      event_type: event,
      payload: { source: 'analytics', ...rest },
    };
    const { error } = await supabase.from('feedback_events').insert(row);
    if (error) {
      // eslint-disable-next-line no-console
      console.warn(`[analytics] failed to record ${event}:`, error.message);
      return false;
    }
    return true;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`[analytics] skipped ${event}:`, (err as Error).message);
    return false;
  }
}
