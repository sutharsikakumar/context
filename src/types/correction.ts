/**
 * User corrections are first-class overrides layered on top of model
 * annotations. They never rewrite the original source or the annotation row.
 * Resolution priority: user correction → manual assignment → deterministic
 * annotation → AI annotation → missing.
 */

import type {
  DetectedLocation,
  DetectedTime,
  IntentType,
  SavedItemPrimaryType,
} from '@/types/annotation';

export type UserCorrectionType =
  | 'type'
  | 'location'
  | 'date'
  | 'entity'
  | 'collection'
  | 'intent'
  | 'duplicate';

export interface UserCorrection {
  id: string;
  savedItemId: string;
  correctionType: UserCorrectionType;
  originalValue?: unknown;
  correctedValue?: unknown;
  createdAt: string;
}

/** Typed corrected-value payloads (stored as JSON). */
export interface TypeCorrectionValue {
  primaryType: SavedItemPrimaryType;
}
export type LocationCorrectionValue = DetectedLocation;
export type DateCorrectionValue = DetectedTime;
export interface IntentCorrectionValue {
  intent: IntentType;
}
export interface DuplicateCorrectionValue {
  duplicateOfSavedItemId?: string;
}

export interface UserCorrectionRow {
  id: string;
  saved_item_id: string;
  correction_type: UserCorrectionType;
  original_value: unknown;
  corrected_value: unknown;
  created_at: string;
}
