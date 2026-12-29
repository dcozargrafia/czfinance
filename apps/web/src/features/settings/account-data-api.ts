import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType } from 'hono/client';
import { api, unwrap, unwrapBlob, withoutTimeLimit } from '#/shared/api';
import { forgetLastSources } from '#/shared/last-source';

export type ConfirmIdentityBody = InferRequestType<(typeof api.api)['user-data']['delete']['$post']>['json'];

/** Everything the signed-in user owns, as a JSON attachment. */
export const exportUserData = () => unwrapBlob(api.api['user-data'].export.$get({}, withoutTimeLimit));

/** The signed-in user's movements, as a CSV attachment. */
export const exportMovementsCsv = () =>
  unwrapBlob(api.api['user-data'].export['movements.csv'].$get({}, withoutTimeLimit));

/** Delete the account and all its data: the session ends, so the whole cache goes with it. */
export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: ConfirmIdentityBody) => unwrap(api.api['user-data']['delete']['$post']({ json })),
    onSuccess: () => queryClient.clear(),
  });
}

/**
 * Empty the account and keep it. The session stays the same, so the gate would not empty the cache
 * by itself, and settings still in it would send the user back to the app instead of onboarding.
 */
export function useStartOver(userId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: ConfirmIdentityBody) => unwrap(api.api['user-data']['start-over']['$post']({ json })),
    onSuccess: () => {
      forgetLastSources(userId);
      queryClient.clear();
    },
  });
}
