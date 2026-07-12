/**
 * Submits user feedback / correction events for a memory or belief.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { SubmitFeedbackRequest } from '@shared/contracts';
import { submitMemoryFeedback } from '@/services/memory';

export interface UseMemoryFeedbackResult {
  submit: (input: SubmitFeedbackRequest) => Promise<void>;
  pending: boolean;
  error: Error | null;
}

export function useMemoryFeedback(): UseMemoryFeedbackResult {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const submit = useCallback(async (input: SubmitFeedbackRequest) => {
    setPending(true);
    setError(null);
    try {
      await submitMemoryFeedback(input);
    } catch (err) {
      if (mounted.current) setError(err as Error);
      throw err;
    } finally {
      if (mounted.current) setPending(false);
    }
  }, []);

  return { submit, pending, error };
}
