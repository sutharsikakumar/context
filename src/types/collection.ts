/**
 * Collections organize REFERENCES to original saved items (many-to-many).
 * Removing an item from a collection never deletes the item; deleting a
 * collection never deletes its items.
 */

import type { SavedItemPrimaryType } from '@/types/annotation';

export type CollectionType = 'system' | 'smart' | 'manual';

export type CollectionView = 'cards' | 'map';

/** Stable identifiers for the default system collections. */
export type SystemCollectionKey =
  | 'view_all'
  | 'events'
  | 'food'
  | 'places'
  | 'reading'
  | 'products'
  | 'unsorted';

/** Typed shape of `definition_json` for system/smart collections. */
export interface CollectionDefinition {
  primaryType?: SavedItemPrimaryType;
  location?: { city?: string; region?: string; country?: string };
  topics?: string[];
  dateRange?: { start?: string; end?: string };
}

export interface Collection {
  id: string;
  userId: string;

  name: string;
  description?: string;

  type: CollectionType;
  defaultView: CollectionView;

  systemKey?: SystemCollectionKey;
  definition?: CollectionDefinition;

  isPinned?: boolean;
  isFavorite?: boolean;

  createdAt: string;
  updatedAt: string;
}

export type CollectionMembershipSource =
  | 'system'
  | 'smart_rule'
  | 'manual'
  | 'model_suggestion';

export interface CollectionMembership {
  id: string;

  collectionId: string;
  savedItemId: string;

  source: CollectionMembershipSource;

  confidence?: number;
  reason?: string;

  createdAt: string;
}

/** Manual removal marker; smart rules must not re-add excluded items. */
export interface CollectionExclusion {
  id: string;
  collectionId: string;
  savedItemId: string;
  createdAt: string;
}

export interface NewCollectionInput {
  name: string;
  description?: string;
  defaultView: CollectionView;
}

/** Snake_case DB row shapes. */
export interface CollectionRowRecord {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  type: CollectionType;
  default_view: CollectionView;
  system_key: SystemCollectionKey | null;
  definition_json: CollectionDefinition | null;
  is_pinned: boolean;
  is_favorite: boolean;
  created_at: string;
  updated_at: string;
}

export interface CollectionMembershipRow {
  id: string;
  collection_id: string;
  saved_item_id: string;
  source: CollectionMembershipSource;
  confidence: number | null;
  reason: string | null;
  created_at: string;
}

export interface CollectionExclusionRow {
  id: string;
  collection_id: string;
  saved_item_id: string;
  created_at: string;
}
