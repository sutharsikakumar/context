/**
 * Pure collection-membership resolution. Given a collection plus the user's
 * items, effective metadata, memberships, and exclusions, computes which
 * saved-item ids the collection contains.
 *
 * Rules:
 *   - View all ALWAYS contains every saved item (no filter, no exclusions).
 *   - Typed system collections contain items whose EFFECTIVE primary type
 *     matches, plus manual memberships, minus exclusions.
 *   - Unsorted contains items with no effective type and no manual membership
 *     in any non-View-all collection. Uncertain items are never hidden.
 *   - Smart/manual collections contain their membership rows minus exclusions.
 *   - Manual memberships are never removed by automatic logic.
 */

import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import type {
  Collection,
  CollectionExclusion,
  CollectionMembership,
  SystemCollectionKey,
} from '@/types/collection';
import type { SavedItemPrimaryType } from '@/types/annotation';
import type { SavedItem } from '@/types/saved-item';

export interface MembershipContext {
  items: readonly SavedItem[];
  /** Effective (correction-aware) metadata per saved-item id. */
  effectiveById: ReadonlyMap<string, EffectiveMetadata>;
  memberships: readonly CollectionMembership[];
  exclusions: readonly CollectionExclusion[];
  /** All collections, used to compute Unsorted. */
  collections: readonly Collection[];
}

const TYPE_BY_SYSTEM_KEY: Partial<Record<SystemCollectionKey, SavedItemPrimaryType>> = {
  events: 'event',
  food: 'food',
  places: 'place',
  reading: 'reading',
  products: 'product',
};

function excludedIds(ctx: MembershipContext, collectionId: string): Set<string> {
  const set = new Set<string>();
  for (const x of ctx.exclusions) {
    if (x.collectionId === collectionId) set.add(x.savedItemId);
  }
  return set;
}

function memberIds(ctx: MembershipContext, collectionId: string): Set<string> {
  const set = new Set<string>();
  for (const m of ctx.memberships) {
    if (m.collectionId === collectionId) set.add(m.savedItemId);
  }
  return set;
}

/** Item ids the given collection contains, in save order (newest first). */
export function resolveCollectionItemIds(
  collection: Collection,
  ctx: MembershipContext,
): string[] {
  const ordered = [...ctx.items].sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));

  if (collection.systemKey === 'view_all') {
    return ordered.map((i) => i.id);
  }

  if (collection.systemKey === 'unsorted') {
    const viewAllIds = new Set(
      ctx.collections.filter((c) => c.systemKey === 'view_all').map((c) => c.id),
    );
    const manuallyPlaced = new Set<string>();
    for (const m of ctx.memberships) {
      if (m.source === 'manual' && !viewAllIds.has(m.collectionId)) {
        manuallyPlaced.add(m.savedItemId);
      }
    }
    return ordered
      .filter((item) => {
        const eff = ctx.effectiveById.get(item.id);
        return !eff?.primaryType && !manuallyPlaced.has(item.id);
      })
      .map((i) => i.id);
  }

  const excluded = excludedIds(ctx, collection.id);
  const members = memberIds(ctx, collection.id);

  const systemType =
    collection.systemKey !== undefined
      ? TYPE_BY_SYSTEM_KEY[collection.systemKey]
      : collection.type === 'system'
        ? collection.definition?.primaryType
        : undefined;

  return ordered
    .filter((item) => {
      if (excluded.has(item.id)) return false;
      if (members.has(item.id)) return true;
      if (systemType) {
        return ctx.effectiveById.get(item.id)?.primaryType === systemType;
      }
      return false;
    })
    .map((i) => i.id);
}

/** Per-collection item counts (used by the Collections screen rows). */
export function computeCollectionCounts(
  collections: readonly Collection[],
  ctx: MembershipContext,
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const c of collections) {
    counts.set(c.id, resolveCollectionItemIds(c, ctx).length);
  }
  return counts;
}
