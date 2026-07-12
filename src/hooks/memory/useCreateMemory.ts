/**
 * Create-memory mutations (text / url / asset upload). Exposes a pending flag
 * and last error, and returns the `CreateMemoryResult` (id + optimistic card).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  createTextMemory,
  createUrlMemory,
  uploadAssetAndCreateMemory,
} from '@/services/memory';
import type {
  CreateMemoryResult,
  CreateTextMemoryInput,
  CreateUrlMemoryInput,
  UploadAssetInput,
} from '@/services/memory';

export interface UseCreateMemoryResult {
  createText: (input: CreateTextMemoryInput) => Promise<CreateMemoryResult>;
  createUrl: (input: CreateUrlMemoryInput) => Promise<CreateMemoryResult>;
  createUpload: (input: UploadAssetInput) => Promise<CreateMemoryResult>;
  pending: boolean;
  error: Error | null;
}

export function useCreateMemory(): UseCreateMemoryResult {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(
    async <T>(fn: () => Promise<T>): Promise<T> => {
      setPending(true);
      setError(null);
      try {
        return await fn();
      } catch (err) {
        if (mounted.current) setError(err as Error);
        throw err;
      } finally {
        if (mounted.current) setPending(false);
      }
    },
    [],
  );

  const createText = useCallback(
    (input: CreateTextMemoryInput) => run(() => createTextMemory(input)),
    [run],
  );
  const createUrl = useCallback(
    (input: CreateUrlMemoryInput) => run(() => createUrlMemory(input)),
    [run],
  );
  const createUpload = useCallback(
    (input: UploadAssetInput) => run(() => uploadAssetAndCreateMemory(input)),
    [run],
  );

  return { createText, createUrl, createUpload, pending, error };
}
