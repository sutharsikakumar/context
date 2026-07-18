/**
 * Deletes a saved item; annotations, memberships, corrections, and enrichment
 * jobs are detached/cascaded in the database.
 */

import { useCallback, useState } from 'react';

import { useLibrary } from '@/hooks/library/library-context';
import { deleteSavedItem } from '@/services/saved-items/savedItemsService';

export function useDeleteSavedItem() {
  const library = useLibrary();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      setPending(true);
      setError(null);
      try {
        await deleteSavedItem(id);
        library.removeItemLocally(id);
        return true;
      } catch (err) {
        setError((err as Error).message);
        return false;
      } finally {
        setPending(false);
      }
    },
    [library],
  );

  return { remove, pending, error };
}
