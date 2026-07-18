/**
 * One saved item with its annotation, corrections, and effective metadata.
 * The item remains fully usable when the annotation is absent.
 */

import { useMemo } from 'react';

import type { EffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import { resolveEffectiveMetadata } from '@/services/annotations/effectiveMetadata';
import { useLibrary } from '@/hooks/library/library-context';
import type { SavedItemAnnotation } from '@/types/annotation';
import type { UserCorrection } from '@/types/correction';
import type { SavedItem } from '@/types/saved-item';

export interface SavedItemResult {
  item: SavedItem | undefined;
  annotation: SavedItemAnnotation | undefined;
  corrections: UserCorrection[];
  effective: EffectiveMetadata;
  loading: boolean;
  refresh: () => Promise<void>;
}

export function useSavedItem(id: string | undefined): SavedItemResult {
  const library = useLibrary();

  const item = useMemo(
    () => library.items.find((i) => i.id === id),
    [library.items, id],
  );
  const annotation = id ? library.annotationsById.get(id) : undefined;
  const corrections = useMemo(
    () => library.corrections.filter((c) => c.savedItemId === id),
    [library.corrections, id],
  );
  const effective = useMemo(
    () => resolveEffectiveMetadata(annotation, corrections),
    [annotation, corrections],
  );

  return {
    item,
    annotation,
    corrections,
    effective,
    loading: library.loading,
    refresh: library.refresh,
  };
}
