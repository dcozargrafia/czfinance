import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType } from 'hono/client';
import { api, unwrap, unwrapBlob } from '#/shared/api';

export type DeleteAccountBody = InferRequestType<(typeof api.api)['user-data']['delete']['$post']>['json'];

/** Everything the signed-in user owns, as a JSON attachment. */
export const exportUserData = () => unwrapBlob(api.api['user-data'].export.$get());

/** The signed-in user's movements, as a CSV attachment. */
export const exportMovementsCsv = () => unwrapBlob(api.api['user-data'].export['movements.csv'].$get());

/** Delete the account and all its data: the session ends, so the whole cache goes with it. */
export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: DeleteAccountBody) => unwrap(api.api['user-data']['delete']['$post']({ json })),
    onSuccess: () => queryClient.clear(),
  });
}
