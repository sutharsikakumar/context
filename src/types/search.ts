/**
 * Search contracts. The BACKEND owns ranking — the client sends a query plus
 * structured filters and renders original saved items in the returned order.
 * No ranking weights live in the frontend.
 */

import type { SavedItemPrimaryType } from '@/types/annotation';

export interface SearchSavedItemsInput {
  query: string;
  collectionId?: string;

  filters?: {
    types?: SavedItemPrimaryType[];

    dateRange?: {
      start?: string;
      end?: string;
    };

    location?: {
      latitude: number;
      longitude: number;
      radiusKm: number;
    };

    sourceApps?: string[];
  };
}

export interface SearchSavedItemResult {
  savedItemId: string;
  score: number;
  matchReasons?: string[];
  matchedContentUnitIds?: string[];
}
