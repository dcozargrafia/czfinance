import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, asRead, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';

/**
 * The demo ledger. The API writes it once and does nothing after that, so this is safe to
 * call on every load of the app shell.
 */
export function useSeedDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    // The one write with a time limit: the API writes this ledger once, so trying again after a cut
    // records nothing twice, and without a limit the button would wait forever.
    mutationFn: async () => await unwrap(api.api.demo.$post(undefined, asRead())),
    onSuccess: () => {
      // Runs on every shell load, so it refreshes only what the shell reads first.
      void invalidateFor(queryClient, 'spending');
      return invalidateFor(queryClient, 'settings');
    },
  });
}
