/** Manual collection creation — no smart-rule setup required. */

import { useCallback, useState } from 'react';

import { useLibrary } from '@/hooks/library/library-context';
import { createCollection } from '@/services/collections/collectionsService';
import type { Collection, NewCollectionInput } from '@/types/collection';

export function useCreateCollection() {
  const library = useLibrary();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = useCallback(
    async (input: NewCollectionInput): Promise<Collection | null> => {
      setPending(true);
      setError(null);
      try {
        const collection = await createCollection(input);
        await library.refresh();
        return collection;
      } catch (err) {
        setError((err as Error).message);
        return null;
      } finally {
        setPending(false);
      }
    },
    [library],
  );

  return { create, pending, error };
}
