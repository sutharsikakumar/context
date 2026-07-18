/**
 * Optimistic ingestion: the original item is inserted into the UI BEFORE any
 * network work, then reconciled with the server row. A save failure removes
 * the optimistic card and surfaces a clear, retryable error — separate from
 * any (invisible) enrichment failure.
 */

import { useCallback, useState } from 'react';

import { useLibrary } from '@/hooks/library/library-context';
import { generateUuid } from '@/services/memory/ids';
import {
  buildOptimisticSavedItem,
  saveSharedItem,
} from '@/services/saved-items/sharedItemIngestionService';
import { requireUserId } from '@/services/supabase';
import type { SavedItem, SharedItemInput } from '@/types/saved-item';

export function useSaveSharedItem() {
  const library = useLibrary();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<SharedItemInput | null>(null);

  const save = useCallback(
    async (input: SharedItemInput): Promise<SavedItem | null> => {
      setPending(true);
      setError(null);
      const optimisticId = generateUuid();
      try {
        const userId = await requireUserId();
        // The original appears instantly — saving never waits on AI.
        library.upsertItem(buildOptimisticSavedItem(input, optimisticId, userId));
        const saved = await saveSharedItem(input);
        library.removeItemLocally(optimisticId);
        library.upsertItem(saved);
        setLastFailedInput(null);
        void library.refreshMetadata();
        return saved;
      } catch (err) {
        // The original content itself failed to save: clear error + retry path,
        // and the local input is preserved for retry.
        library.removeItemLocally(optimisticId);
        setError((err as Error).message);
        setLastFailedInput(input);
        return null;
      } finally {
        setPending(false);
      }
    },
    [library],
  );

  const retry = useCallback(async (): Promise<SavedItem | null> => {
    if (!lastFailedInput) return null;
    return save(lastFailedInput);
  }, [lastFailedInput, save]);

  return { save, retry, canRetry: lastFailedInput !== null, pending, error };
}
