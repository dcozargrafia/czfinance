import { useQueryClient } from '@tanstack/react-query';
import { authClient } from '#/features/auth/auth-client';
import { dropPushOnSignOut } from './push-api';

/**
 * Sign out of this browser and drop everything the account fetched and its push subscription, so
 * the next person on the device finds none of it. The cache empties after the session ends:
 * emptied before, the screens still mounted would fetch the account's data again with the old
 * cookie.
 */
export function useSignOut() {
  const queryClient = useQueryClient();
  return async () => {
    // Before the session ends: forgetting the endpoint on the server needs it (#126).
    await dropPushOnSignOut();
    await authClient.signOut();
    queryClient.clear();
  };
}
