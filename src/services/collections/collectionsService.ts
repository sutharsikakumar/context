/**
 * Collections data access. Collections hold references to original items;
 * deleting a collection never deletes items (FK cascade removes memberships
 * only).
 */

import { supabase, requireUserId } from '@/services/supabase';
import type {
  Collection,
  CollectionRowRecord,
  CollectionView,
  NewCollectionInput,
} from '@/types/collection';

const COLLECTION_COLUMNS =
  'id, user_id, name, description, type, default_view, system_key, definition_json, ' +
  'is_pinned, is_favorite, created_at, updated_at';

export function mapCollectionRow(row: CollectionRowRecord): Collection {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    description: row.description ?? undefined,
    type: row.type,
    defaultView: row.default_view,
    systemKey: row.system_key ?? undefined,
    definition: row.definition_json ?? undefined,
    isPinned: row.is_pinned,
    isFavorite: row.is_favorite,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Creates the default system collections (idempotent) and returns all. */
export async function ensureDefaultCollections(): Promise<Collection[]> {
  const { error } = await supabase.rpc('ensure_default_collections');
  if (error) throw new Error(`Failed to ensure default collections: ${error.message}`);
  return listCollections();
}

export async function listCollections(): Promise<Collection[]> {
  const { data, error } = await supabase
    .from('collections')
    .select(COLLECTION_COLUMNS)
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Failed to load collections: ${error.message}`);
  return ((data ?? []) as unknown as CollectionRowRecord[]).map(mapCollectionRow);
}

export async function getCollection(id: string): Promise<Collection | null> {
  const { data, error } = await supabase
    .from('collections')
    .select(COLLECTION_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`Failed to load collection: ${error.message}`);
  return data ? mapCollectionRow(data as unknown as CollectionRowRecord) : null;
}

/** Manual collection creation — works entirely without AI. */
export async function createCollection(input: NewCollectionInput): Promise<Collection> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('collections')
    .insert({
      user_id: userId,
      name: input.name.trim(),
      description: input.description?.trim() || null,
      type: 'manual',
      default_view: input.defaultView,
    })
    .select(COLLECTION_COLUMNS)
    .single();
  if (error) throw new Error(`Failed to create collection: ${error.message}`);
  return mapCollectionRow(data as unknown as CollectionRowRecord);
}

export async function updateCollection(
  id: string,
  fields: Partial<{
    name: string;
    description: string;
    defaultView: CollectionView;
    isPinned: boolean;
    isFavorite: boolean;
  }>,
): Promise<void> {
  const patch: Record<string, unknown> = {};
  if (fields.name !== undefined) patch.name = fields.name.trim();
  if (fields.description !== undefined) patch.description = fields.description.trim() || null;
  if (fields.defaultView !== undefined) patch.default_view = fields.defaultView;
  if (fields.isPinned !== undefined) patch.is_pinned = fields.isPinned;
  if (fields.isFavorite !== undefined) patch.is_favorite = fields.isFavorite;
  const { error } = await supabase.from('collections').update(patch).eq('id', id);
  if (error) throw new Error(`Failed to update collection: ${error.message}`);
}

/** Deletes the collection only — its items always survive. */
export async function deleteCollection(id: string): Promise<void> {
  const { error } = await supabase.from('collections').delete().eq('id', id);
  if (error) throw new Error(`Failed to delete collection: ${error.message}`);
}
