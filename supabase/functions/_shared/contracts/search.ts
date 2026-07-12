/**
 * LOCKED SHARED CONTRACT — search and memory card DTOs.
 */

import type { ContentType, MemorySourceType, MemoryStatus } from './memory.ts';

export interface SearchMemoriesRequest {
  query: string;
  /** Default 20, max 50. */
  limit?: number;
  filters?: {
    contentTypes?: ContentType[];
    sourceTypes?: MemorySourceType[];
    /** ISO 8601 */
    createdAfter?: string;
    /** ISO 8601 */
    createdBefore?: string;
    latitude?: number;
    longitude?: number;
    radiusKm?: number;
  };
}

/** Canonical card shape rendered by the frontend for list, search, and map. */
export interface MemoryCardDTO {
  id: string;
  status: MemoryStatus;
  sourceType: MemorySourceType;
  sourceUrl?: string;
  /** Short-lived signed URL; never a raw storage path. */
  thumbnailUrl?: string;
  title: string;
  summary: string;
  contentType: ContentType;
  topics: string[];
  location?: {
    name?: string;
    city?: string;
    latitude?: number;
    longitude?: number;
  };
  /** ISO 8601 — client capture time when known, else server created_at. */
  capturedAt: string;
  needsReview: boolean;
}

export interface SearchResultItem extends MemoryCardDTO {
  /** Combined hybrid score (higher is better). Not comparable across queries. */
  score: number;
  /** Human-readable reasons, e.g. "matches 'ice cream'", "similar meaning". */
  matchReasons: string[];
}

export interface SearchMemoriesResponse {
  results: SearchResultItem[];
}

/**
 * Hybrid score composition (see MVP brief §6). Weights are starting points,
 * not tuned values; they live in the database RPC as parameters with these
 * defaults so they can be adjusted in one place.
 */
export const HYBRID_SEARCH_WEIGHTS = {
  vector: 0.55,
  fullText: 0.3,
  recency: 0.15,
} as const;
