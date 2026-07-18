/** Pure client-side search-input validation (empty query = filter-only). */

import type { SearchSavedItemsInput } from '@/types/search';

export function validateSearchInput(input: SearchSavedItemsInput): string | null {
  const location = input.filters?.location;
  if (location) {
    if (Math.abs(location.latitude) > 90 || Math.abs(location.longitude) > 180) {
      return 'Location filter has invalid coordinates.';
    }
    if (!(location.radiusKm > 0)) {
      return 'Location filter needs a positive radius.';
    }
  }
  if (input.query.length > 500) return 'Search query is too long.';
  return null;
}
