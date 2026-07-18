/**
 * Search service. The backend RPC owns ranking — this module only shapes the
 * typed input, invokes `search_saved_items`, and maps ranked ids back.
 */

import { validateSearchInput } from '@/services/search/searchValidation';
import { supabase } from '@/services/supabase';
import type { SearchSavedItemResult, SearchSavedItemsInput } from '@/types/search';

export { validateSearchInput } from '@/services/search/searchValidation';

interface SearchRow {
  saved_item_id: string;
  score: number;
  match_reasons: string[] | null;
}

export async function searchSavedItems(
  input: SearchSavedItemsInput,
): Promise<SearchSavedItemResult[]> {
  const validationError = validateSearchInput(input);
  if (validationError) throw new Error(validationError);

  const { data, error } = await supabase.rpc('search_saved_items', {
    p_query: input.query,
    p_collection_id: input.collectionId ?? null,
    p_types: input.filters?.types ?? null,
    p_date_start: input.filters?.dateRange?.start ?? null,
    p_date_end: input.filters?.dateRange?.end ?? null,
    p_lat: input.filters?.location?.latitude ?? null,
    p_lng: input.filters?.location?.longitude ?? null,
    p_radius_km: input.filters?.location?.radiusKm ?? null,
    p_source_apps: input.filters?.sourceApps ?? null,
  });
  if (error) throw new Error(`Search failed: ${error.message}`);

  return ((data ?? []) as SearchRow[]).map((row) => ({
    savedItemId: row.saved_item_id,
    score: row.score,
    matchReasons: row.match_reasons ?? undefined,
  }));
}
