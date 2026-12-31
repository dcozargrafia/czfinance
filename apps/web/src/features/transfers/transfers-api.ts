import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { useReturnPages } from '#/shared/hooks/use-return-pages';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type Transfer = InferResponseType<typeof api.api.transfers.$get, 200>[number];
export type NewTransfer = InferRequestType<typeof api.api.transfers.$post>['json'];
export type TransferPatch = InferRequestType<(typeof api.api.transfers)[':id']['$patch']>['json'];
export type TransferFilters = InferRequestType<typeof api.api.transfers.$get>['query'];

/** The whole list, a page at a time. A write refreshes every loaded page in order, each from the new end of the one before. */
export function useTransferPages(filters: Omit<TransferFilters, 'cursor'>) {
  const pages = infiniteQueryOptions({
    queryKey: [queryKeys.transfers, 'pages', filters],
    queryFn: async ({ pageParam }) => unwrap(api.api.transfers.page.$get({ query: { ...filters, cursor: pageParam } })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor,
  });
  useReturnPages(pages);
  return useInfiniteQuery({ ...pages, select: (data) => data.pages.flatMap((page) => page.items) });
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

export function useUpdateTransfer() {
  const invalidate = useInvalidateTransfers();
  return useMutation({
    mutationFn: async ({ id, json }: { id: string; json: TransferPatch }) =>
      unwrap(api.api.transfers[':id'].$patch({ param: { id }, json })),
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
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.transfers[':id'].$delete({ param: { id } })),
    onSuccess: ({ backInInbox }) => {
      void invalidateFor(queryClient, 'money');
      if (backInInbox) void invalidateFor(queryClient, 'bankSync');
    },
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
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api['bank-sync'].inbox.transfer[':id'].undo.$post({ param: { id } })),
    onSuccess: () => {
      void invalidateFor(queryClient, 'money');
      void invalidateFor(queryClient, 'bankSync');
    },
  });
}
