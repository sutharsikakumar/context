/**
 * Progressive-enrichment realtime: streams annotation and membership changes
 * for the current user so metadata appears around already-visible originals.
 * No user-facing "processing" state exists — the subscription only triggers
 * data refreshes; consumers apply the annotation revision guard.
 */

import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase } from '@/services/supabase';

export interface EnrichmentSubscription {
  unsubscribe: () => void;
}

/**
 * Subscribes to annotation + membership changes for `userId`. `onChange` is a
 * cue to refetch; it carries no payload so stale events can never overwrite
 * newer local data directly.
 */
export function subscribeToEnrichmentUpdates(
  userId: string,
  onChange: () => void,
): EnrichmentSubscription {
  const channel: RealtimeChannel = supabase
    .channel(`enrichment:${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'saved_item_annotations',
        filter: `user_id=eq.${userId}`,
      },
      onChange,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'collection_memberships',
        filter: `user_id=eq.${userId}`,
      },
      onChange,
    )
    .subscribe();

  return {
    unsubscribe: () => {
      void supabase.removeChannel(channel);
    },
  };
}
