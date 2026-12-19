import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type BankConnections = InferResponseType<(typeof api.api)['bank-sync']['connections']['$get'], 200>;
export type BankConnectionRow = BankConnections[number];
export type BankConnectionLink = BankConnectionRow['links'][number];
export type BankListItem = InferResponseType<(typeof api.api)['bank-sync']['aspsps']['$get'], 200>[number];
export type StartConnectionInput = InferRequestType<(typeof api.api)['bank-sync']['connections']['$post']>['json'];
export type LinkPatch = InferRequestType<(typeof api.api)['bank-sync']['links'][':id']['$patch']>['json'];

/** One root for the whole slice: the credential, the bank list and the connections all refresh together. */
const bankSyncKey = queryKeys.bankSync;

export const bankConnectionsQuery = queryOptions({
  queryKey: [bankSyncKey, 'connections'],
  queryFn: async () => unwrap(api.api['bank-sync'].connections.$get()),
});

export function useBankConnections() {
  return useQuery(bankConnectionsQuery);
}

/** The banks the user's own application can reach in a country; only fetched once the picker opens. */
export function useBankList(country: string) {
  return useQuery({
    queryKey: [bankSyncKey, 'aspsps', country],
    queryFn: async () => unwrap(api.api['bank-sync'].aspsps.$get({ query: { country } })),
  });
}

/** Starts the authorization; the browser then leaves the app for the bank. */
export function useStartConnection() {
  return useMutation({
    mutationFn: async (json: StartConnectionInput) => unwrap(api.api['bank-sync'].connections.$post({ json })),
    onSuccess: ({ url }) => window.location.assign(url),
  });
}

/** Maps a bank account to a product, or unmaps it with null. */
export function useUpdateBankLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, json }: { id: string; json: LinkPatch }) =>
      unwrap(api.api['bank-sync'].links[':id'].$patch({ param: { id }, json })),
    onSuccess: () => invalidateFor(queryClient, 'bankSync'),
  });
}

/** Syncs one mapped account now; the daily sync keeps running, this only complements it. */
export function useSyncBankLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api['bank-sync'].links[':id'].sync.$post({ param: { id } })),
    onSuccess: () => invalidateFor(queryClient, 'bankSync'),
  });
}

export function useDeleteBankConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api['bank-sync'].connections[':id'].$delete({ param: { id } })),
    onSuccess: () => invalidateFor(queryClient, 'bankSync'),
  });
}
