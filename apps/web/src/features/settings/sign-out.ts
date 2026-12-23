import { useQueryClient } from '@tanstack/react-query';
import { authClient } from '#/features/auth/auth-client';

/**
 * Sign out of this browser and drop everything the account fetched, so the next person on the
 * device finds none of it. The cache empties after the session ends: emptied before, the screens
 * still mounted would fetch the account's data again with the old cookie.
 */
export function useSignOut() {
  const queryClient = useQueryClient();
  return async () => {
    await authClient.signOut();
    queryClient.clear();
  };
}
