/**
 * Annotation + correction data access. Annotations are written by the backend
 * enrichment worker (service role) in production; owner-scoped writes exist
 * for demo seeding and local tooling. Corrections are first-class user records
 * that override annotations at read time (see effectiveMetadata.ts).
 */

import { supabase, requireUserId } from '@/services/supabase';
import type {
  SavedItemAnnotation,
  SavedItemAnnotationRow,
  SavedItemPrimaryType,
} from '@/types/annotation';
import type {
  UserCorrection,
  UserCorrectionRow,
  UserCorrectionType,
} from '@/types/correction';

const ANNOTATION_COLUMNS =
  'id, saved_item_id, revision, primary_type, extracted_text, topics, entities, ' +
  'location, event_time, possible_intents, annotation_version, model_version, ' +
  'created_at, updated_at';

export function mapAnnotationRow(row: SavedItemAnnotationRow): SavedItemAnnotation {
  return {
    id: row.id,
    savedItemId: row.saved_item_id,
    revision: row.revision,
    primaryType: row.primary_type ?? undefined,
    extractedText: row.extracted_text ?? undefined,
    topics: row.topics ?? undefined,
    entities: row.entities ?? undefined,
    location: row.location ?? undefined,
    eventTime: row.event_time ?? undefined,
    possibleIntents: row.possible_intents ?? undefined,
    annotationVersion: row.annotation_version ?? undefined,
    modelVersion: row.model_version ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** All annotations for the current user, keyed by saved-item id. */
export async function listAnnotations(): Promise<Map<string, SavedItemAnnotation>> {
  const { data, error } = await supabase
    .from('saved_item_annotations')
    .select(ANNOTATION_COLUMNS);
  if (error) throw new Error(`Failed to load annotations: ${error.message}`);
  const map = new Map<string, SavedItemAnnotation>();
  for (const row of (data ?? []) as unknown as SavedItemAnnotationRow[]) {
    map.set(row.saved_item_id, mapAnnotationRow(row));
  }
  return map;
}

export async function getAnnotation(
  savedItemId: string,
): Promise<SavedItemAnnotation | null> {
  const { data, error } = await supabase
    .from('saved_item_annotations')
    .select(ANNOTATION_COLUMNS)
    .eq('saved_item_id', savedItemId)
    .maybeSingle();
  if (error) throw new Error(`Failed to load annotation: ${error.message}`);
  return data ? mapAnnotationRow(data as unknown as SavedItemAnnotationRow) : null;
}

/** Owner-scoped annotation upsert (demo seeding / local tooling). */
export async function upsertAnnotation(
  savedItemId: string,
  fields: {
    primaryType?: SavedItemPrimaryType;
    extractedText?: string;
    topics?: string[];
    location?: SavedItemAnnotation['location'];
    eventTime?: SavedItemAnnotation['eventTime'];
    possibleIntents?: SavedItemAnnotation['possibleIntents'];
    entities?: SavedItemAnnotation['entities'];
  },
): Promise<void> {
  const userId = await requireUserId();
  const { error } = await supabase.from('saved_item_annotations').upsert(
    {
      saved_item_id: savedItemId,
      user_id: userId,
      primary_type: fields.primaryType ?? null,
      extracted_text: fields.extractedText ?? null,
      topics: fields.topics ?? null,
      entities: fields.entities ?? null,
      location: fields.location ?? null,
      event_time: fields.eventTime ?? null,
      possible_intents: fields.possibleIntents ?? null,
      annotation_version: 'demo-1',
    },
    { onConflict: 'saved_item_id' },
  );
  if (error) throw new Error(`Failed to write annotation: ${error.message}`);
}

const CORRECTION_COLUMNS =
  'id, saved_item_id, correction_type, original_value, corrected_value, created_at';

export function mapCorrectionRow(row: UserCorrectionRow): UserCorrection {
  return {
    id: row.id,
    savedItemId: row.saved_item_id,
    correctionType: row.correction_type,
    originalValue: row.original_value ?? undefined,
    correctedValue: row.corrected_value ?? undefined,
    createdAt: row.created_at,
  };
}

export async function listCorrections(savedItemId?: string): Promise<UserCorrection[]> {
  let query = supabase.from('user_corrections').select(CORRECTION_COLUMNS);
  if (savedItemId) query = query.eq('saved_item_id', savedItemId);
  const { data, error } = await query;
  if (error) throw new Error(`Failed to load corrections: ${error.message}`);
  return ((data ?? []) as unknown as UserCorrectionRow[]).map(mapCorrectionRow);
}

export async function addCorrection(
  savedItemId: string,
  correctionType: UserCorrectionType,
  correctedValue: unknown,
  originalValue?: unknown,
): Promise<UserCorrection> {
  const userId = await requireUserId();
  const { data, error } = await supabase
    .from('user_corrections')
    .insert({
      saved_item_id: savedItemId,
      user_id: userId,
      correction_type: correctionType,
      corrected_value: correctedValue ?? null,
      original_value: originalValue ?? null,
    })
    .select(CORRECTION_COLUMNS)
    .single();
  if (error) throw new Error(`Failed to save correction: ${error.message}`);
  return mapCorrectionRow(data as unknown as UserCorrectionRow);
}
