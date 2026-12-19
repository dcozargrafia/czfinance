import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';

/**
 * The demo ledger. The API writes it once and does nothing after that, so this is safe to
 * call on every load of the app shell.
 */
export function useSeedDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => await unwrap(api.api.demo.$post()),
    onSuccess: () => {
      // Runs on every shell load, so it refreshes only what the shell reads first.
      void invalidateFor(queryClient, 'spending');
      return invalidateFor(queryClient, 'settings');
    },
  });
}
