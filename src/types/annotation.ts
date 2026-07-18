/**
 * AI annotation model. Annotations are invisible, correctable metadata AROUND
 * the original saved item. They power collections, filters, search, and map
 * placement — they must never become the primary displayed content.
 *
 * Save intent is represented as uncertain hypotheses; passive saving is never
 * treated as proof of preference, and no global user-belief records exist.
 */

export type SavedItemPrimaryType =
  | 'event'
  | 'food'
  | 'place'
  | 'product'
  | 'reading'
  | 'idea'
  | 'person'
  | 'travel'
  | 'other';

export interface DetectedEntity {
  id: string;
  type: string;
  name: string;
  normalizedName?: string;
  confidence: number;
}

export interface DetectedLocation {
  name?: string;
  address?: string;
  city?: string;
  region?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  confidence?: number;
}

export interface DetectedTime {
  start?: string;
  end?: string;
  timezone?: string;
  confidence?: number;
}

export type IntentType =
  | 'visit'
  | 'attend'
  | 'buy'
  | 'read'
  | 'research'
  | 'try'
  | 'share_with_someone'
  | 'visual_inspiration'
  | 'reference'
  | 'unknown';

export interface IntentHypothesis {
  intent: IntentType;
  probability: number;
  evidenceSignals?: string[];
}

export interface SavedItemAnnotation {
  id: string;
  savedItemId: string;

  /** Monotonic write counter — clients must discard lower-revision updates. */
  revision: number;

  primaryType?: SavedItemPrimaryType;

  extractedText?: string;
  topics?: string[];
  entities?: DetectedEntity[];

  location?: DetectedLocation;
  eventTime?: DetectedTime;

  possibleIntents?: IntentHypothesis[];

  annotationVersion?: string;
  modelVersion?: string;
  createdAt: string;
  updatedAt: string;
}

export type ContentUnitType =
  | 'ocr_region'
  | 'document_page'
  | 'text_chunk'
  | 'video_frame'
  | 'video_transcript'
  | 'webpage_section'
  | 'image_region';

export interface ContentUnit {
  id: string;
  savedItemId: string;
  unitType: ContentUnitType;

  text?: string;

  pageNumber?: number;
  frameStartMs?: number;
  frameEndMs?: number;

  boundingBox?: [number, number, number, number];

  metadata?: Record<string, unknown>;
}

export interface ExtractedClaim {
  id: string;
  savedItemId: string;
  contentUnitId?: string;

  predicate: string;
  value: unknown;
  normalizedValue?: unknown;

  confidence: number;

  evidence?: {
    textSpan?: string;
    pageNumber?: number;
    frameStartMs?: number;
    frameEndMs?: number;
    boundingBox?: [number, number, number, number];
  };

  modelVersion?: string;
  extractionVersion?: string;
}

/** Snake_case DB row shape for `public.saved_item_annotations`. */
export interface SavedItemAnnotationRow {
  id: string;
  saved_item_id: string;
  revision: number;
  primary_type: SavedItemPrimaryType | null;
  extracted_text: string | null;
  topics: string[] | null;
  entities: DetectedEntity[] | null;
  location: DetectedLocation | null;
  event_time: DetectedTime | null;
  possible_intents: IntentHypothesis[] | null;
  annotation_version: string | null;
  model_version: string | null;
  created_at: string;
  updated_at: string;
}
