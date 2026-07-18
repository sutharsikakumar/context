/**
 * Map selector hook: items with valid effective coordinates become points;
 * everything else is counted so the card view can surface it.
 */

import { useMemo } from 'react';

import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import { selectMapPoints, type MapSelection } from '@/services/map/mapPoints';
import type { SavedItem } from '@/types/saved-item';

export function useMappedSavedItems(
  items: readonly SavedItem[],
  effectiveById: ReadonlyMap<string, EffectiveMetadata>,
): MapSelection {
  return useMemo(() => selectMapPoints(items, effectiveById), [items, effectiveById]);
}
