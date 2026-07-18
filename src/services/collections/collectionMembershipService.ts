/**
 * Membership data access + rules:
 *   - Manual adds clear any exclusion (an explicit user action wins).
 *   - Manual removals create an exclusion so smart rules can't re-add.
 *   - Automatic logic must call `addSmartMembership`, which respects
 *     exclusions and never touches manual memberships.
 */

import { supabase, requireUserId } from '@/services/supabase';
import type {
  CollectionExclusion,
  CollectionExclusionRow,
  CollectionMembership,
  CollectionMembershipRow,
} from '@/types/collection';

const MEMBERSHIP_COLUMNS =
  'id, collection_id, saved_item_id, source, confidence, reason, created_at';
const EXCLUSION_COLUMNS = 'id, collection_id, saved_item_id, created_at';

export function mapMembershipRow(row: CollectionMembershipRow): CollectionMembership {
  return {
    id: row.id,
    collectionId: row.collection_id,
    savedItemId: row.saved_item_id,
    source: row.source,
    confidence: row.confidence ?? undefined,
    reason: row.reason ?? undefined,
    createdAt: row.created_at,
  };
}

export function mapExclusionRow(row: CollectionExclusionRow): CollectionExclusion {
  return {
    id: row.id,
    collectionId: row.collection_id,
    savedItemId: row.saved_item_id,
    createdAt: row.created_at,
  };
}

export async function listMemberships(): Promise<CollectionMembership[]> {
  const { data, error } = await supabase
    .from('collection_memberships')
    .select(MEMBERSHIP_COLUMNS);
  if (error) throw new Error(`Failed to load memberships: ${error.message}`);
  return ((data ?? []) as unknown as CollectionMembershipRow[]).map(mapMembershipRow);
}

export async function listExclusions(): Promise<CollectionExclusion[]> {
  const { data, error } = await supabase
    .from('collection_exclusions')
    .select(EXCLUSION_COLUMNS);
  if (error) throw new Error(`Failed to load exclusions: ${error.message}`);
  return ((data ?? []) as unknown as CollectionExclusionRow[]).map(mapExclusionRow);
}

export async function listMembershipsForItem(
  savedItemId: string,
): Promise<CollectionMembership[]> {
  const { data, error } = await supabase
    .from('collection_memberships')
    .select(MEMBERSHIP_COLUMNS)
    .eq('saved_item_id', savedItemId);
  if (error) throw new Error(`Failed to load memberships: ${error.message}`);
  return ((data ?? []) as unknown as CollectionMembershipRow[]).map(mapMembershipRow);
}

/** Manual add: clears any exclusion, then upserts a manual membership. */
export async function addToCollection(
  collectionId: string,
  savedItemId: string,
): Promise<void> {
  const userId = await requireUserId();
  await supabase
    .from('collection_exclusions')
    .delete()
    .eq('collection_id', collectionId)
    .eq('saved_item_id', savedItemId);
  const { error } = await supabase.from('collection_memberships').upsert(
    {
      collection_id: collectionId,
      saved_item_id: savedItemId,
      user_id: userId,
      source: 'manual',
    },
    { onConflict: 'collection_id,saved_item_id' },
  );
  if (error) throw new Error(`Failed to add to collection: ${error.message}`);
}

/**
 * Manual removal: deletes the membership AND records an exclusion so smart
 * rules do not instantly re-add the item. Never deletes the item itself.
 */
export async function removeFromCollection(
  collectionId: string,
  savedItemId: string,
): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase
    .from('collection_memberships')
    .delete()
    .eq('collection_id', collectionId)
    .eq('saved_item_id', savedItemId);
  if (error) throw new Error(`Failed to remove from collection: ${error.message}`);
  const { error: exclusionError } = await supabase.from('collection_exclusions').upsert(
    {
      collection_id: collectionId,
      saved_item_id: savedItemId,
      user_id: userId,
    },
    { onConflict: 'collection_id,saved_item_id' },
  );
  if (exclusionError) {
    throw new Error(`Failed to record removal: ${exclusionError.message}`);
  }
}

/**
 * Automatic (smart-rule) add. Skips excluded items and never downgrades an
 * existing manual membership (upsert ignores duplicates).
 */
export async function addSmartMembership(
  collectionId: string,
  savedItemId: string,
  confidence: number,
  reason: string,
): Promise<void> {
  const userId = await requireUserId();
  const { data: excluded } = await supabase
    .from('collection_exclusions')
    .select('id')
    .eq('collection_id', collectionId)
    .eq('saved_item_id', savedItemId)
    .maybeSingle();
  if (excluded) return;
  const { error } = await supabase.from('collection_memberships').upsert(
    {
      collection_id: collectionId,
      saved_item_id: savedItemId,
      user_id: userId,
      source: 'smart_rule',
      confidence,
      reason,
    },
    { onConflict: 'collection_id,saved_item_id', ignoreDuplicates: true },
  );
  if (error) throw new Error(`Failed to add smart membership: ${error.message}`);
}
