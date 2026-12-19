import { useEffect } from 'react';
import { useSeedDemo } from './demo-api';

/**
 * Seeds the demo ledger for a guest that has none. A failed seed is not retried in a loop: the
 * guest lands on an empty app and the error is shown instead.
 */
export function useGuestSeed(enabled: boolean) {
  const seed = useSeedDemo();
  const { mutate: seedDemo } = seed;
  useEffect(() => {
    if (!enabled || seed.isPending || seed.isError) return;
    seedDemo();
  }, [enabled, seed.isPending, seed.isError, seedDemo]);
}
