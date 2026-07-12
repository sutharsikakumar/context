/**
 * Profile-beliefs read service (brief §11 "Profile data"). Exposes the user's
 * high-signal beliefs so a future profile UI can render them; no profile UI is
 * a day-one blocker. RLS scopes rows to the caller — no user filter is needed
 * (and none is trusted from the client).
 */

import { supabase } from '@/services/supabase';
import type { ProfileBeliefRow } from '@/types/database';

/** Minimal belief summary surfaced to the client. */
export interface ProfileBeliefSummary {
  id: string;
  facet: string;
  attribute: string;
  confidence: number;
  status: 'active' | 'emerging';
  supportingEvidenceCount: number;
  lastObservedAt?: string;
}

/** Statuses considered high-signal enough to surface (brief §11). */
const SURFACED_STATUSES = ['active', 'emerging'] as const;

/**
 * Lists the current user's `active`/`emerging` beliefs, highest confidence
 * first. Returns an empty list when the profile has no promoted beliefs yet.
 */
export async function listProfileBeliefs(
  limit = 50,
): Promise<ProfileBeliefSummary[]> {
  const { data, error } = await supabase
    .from('profile_beliefs')
    .select('id,facet,attribute,confidence,status,supporting_evidence_count,last_observed_at')
    .in('status', SURFACED_STATUSES as unknown as string[])
    .order('confidence', { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 200))
    .returns<ProfileBeliefRow[]>();
  if (error) throw new Error(`listProfileBeliefs failed: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    facet: row.facet,
    attribute: row.attribute,
    confidence: row.confidence,
    status: row.status as 'active' | 'emerging',
    supportingEvidenceCount: row.supporting_evidence_count,
    lastObservedAt: row.last_observed_at ?? undefined,
  }));
}
