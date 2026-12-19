import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type Transfer = InferResponseType<typeof api.api.transfers.$get, 200>[number];
export type NewTransfer = InferRequestType<typeof api.api.transfers.$post>['json'];
export type TransferFilters = InferRequestType<typeof api.api.transfers.$get>['query'];

export const transfersQuery = (filters: TransferFilters = {}) =>
  queryOptions({
    queryKey: [queryKeys.transfers, filters],
    queryFn: async () => unwrap(api.api.transfers.$get({ query: filters })),
  });

export function useTransfers(filters?: TransferFilters) {
  return useQuery(transfersQuery(filters));
}

function useInvalidateTransfers() {
  const queryClient = useQueryClient();
  return () => void invalidateFor(queryClient, 'money');
}

export function useCreateTransfer() {
  const invalidate = useInvalidateTransfers();
  return useMutation({
    mutationFn: async (json: NewTransfer) => unwrap(api.api.transfers.$post({ json })),
    onSuccess: invalidate,
  });
}

export function useMarkTransferReceived() {
  const invalidate = useInvalidateTransfers();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.transfers[':id'].received.$post({ param: { id }, json: {} })),
    onSuccess: invalidate,
  });
}

export function useDeleteTransfer() {
  const invalidate = useInvalidateTransfers();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.transfers[':id'].$delete({ param: { id } })),
    onSuccess: invalidate,
  });
}

/** Puts the movements a conversion deleted back, and the transfer goes with them (S5). */
export function useUndoTransferConversion() {
  const invalidate = useInvalidateTransfers();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.transfers[':id']['undo-conversion'].$post({ param: { id } })),
    onSuccess: invalidate,
  });
}

/** Puts the rows a transfer booked from the inbox back to waiting, and the transfer goes with them (S5). */
export function useUndoInboxTransfer() {
  const invalidate = useInvalidateTransfers();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api['bank-sync'].inbox.transfer[':id'].undo.$post({ param: { id } })),
    onSuccess: invalidate,
  });
}
