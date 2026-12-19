import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type BankCredentials = InferResponseType<(typeof api.api)['bank-sync']['credentials']['$get'], 200>;
export type NewBankCredentials = InferRequestType<(typeof api.api)['bank-sync']['credentials']['$put']>['json'];

export const bankCredentialsQuery = queryOptions({
  queryKey: [queryKeys.bankSync],
  queryFn: async () => unwrap(api.api['bank-sync'].credentials.$get()),
});

export function useBankCredentials() {
  return useQuery(bankCredentialsQuery);
}

export function useSaveBankCredentials() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: NewBankCredentials) => unwrap(api.api['bank-sync'].credentials.$put({ json })),
    onSuccess: () => invalidateFor(queryClient, 'bankSync'),
  });
}

export function useDeleteBankCredentials() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => unwrap(api.api['bank-sync'].credentials.$delete()),
    onSuccess: () => invalidateFor(queryClient, 'bankSync'),
  });
}
