import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { settledIncomesToast } from '#/features/expected-incomes/expected-incomes-api';
import { api, asRead, unwrap } from '#/shared/api';
import { useReturnPages } from '#/shared/hooks/use-return-pages';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type Transaction = InferResponseType<typeof api.api.transactions.$get, 200>[number];
export type NewTransaction = InferRequestType<typeof api.api.transactions.$post>['json'];
export type TransactionFilters = InferRequestType<typeof api.api.transactions.$get>['query'];
export type TransactionPatch = InferRequestType<(typeof api.api.transactions)[':id']['$patch']>['json'];
export type ConvertToTransferInput = InferRequestType<typeof api.api.transfers.convert.$post>['json'];
export type SetTransactionsCategoryInput = InferRequestType<typeof api.api.transactions.category.$post>['json'];
export type SetTransactionsExcludedInput = InferRequestType<typeof api.api.transactions.exclusion.$post>['json'];

export const transactionsQuery = (filters: TransactionFilters = { limit: 20 }) =>
  queryOptions({
    queryKey: [queryKeys.transactions, filters],
    queryFn: async () => unwrap(api.api.transactions.$get({ query: filters })),
  });

export function useTransactions(filters?: TransactionFilters) {
  return useQuery(transactionsQuery(filters));
}

/** The whole list, a page at a time. A write refreshes every loaded page in order, each from the new end of the one before. */
export function useTransactionPages(filters: Omit<TransactionFilters, 'cursor'>) {
  const pages = infiniteQueryOptions({
    queryKey: [queryKeys.transactions, 'pages', filters],
    queryFn: async ({ pageParam }) =>
      unwrap(api.api.transactions.page.$get({ query: { ...filters, cursor: pageParam } })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor,
  });
  useReturnPages(pages);
  return useInfiniteQuery({
    ...pages,
    select: (data) => data.pages.flatMap((page) => page.items),
    // A filter keeps the list on screen until the new one comes: a short page would lose its position.
    placeholderData: (previous) => previous,
  });
}

/** The day of the oldest movement, whatever the filters: null when there is none. */
export function useFirstTransactionDay() {
  return useQuery({
    queryKey: [queryKeys.transactions, 'first-day'],
    queryFn: async () => (await unwrap(api.api.transactions['first-day'].$get())).day,
  });
}

export type SummaryFilters = InferRequestType<typeof api.api.transactions.summary.$get>['query'];

/** Income and expense totals per currency, summed by the API (no page limit). */
export function useTransactionSummary(filters: SummaryFilters) {
  return useQuery({
    queryKey: [queryKeys.transactions, 'summary', filters],
    queryFn: async () => unwrap(api.api.transactions.summary.$get({ query: filters })),
    placeholderData: (previous) => previous,
  });
}

/** Recording a movement changes balances too. */
function useInvalidateTransactions() {
  const queryClient = useQueryClient();
  return () => void invalidateFor(queryClient, 'money');
}

export function useCreateTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: NewTransaction) => unwrap(api.api.transactions.$post({ json })),
    onSuccess: ({ settledIncome }) => {
      void invalidateFor(queryClient, 'money');
      settledIncomesToast(queryClient, settledIncome ? [settledIncome] : []);
    },
  });
}

export function useUpdateTransaction() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async ({ id, json }: { id: string; json: TransactionPatch }) =>
      unwrap(api.api.transactions[':id'].$patch({ param: { id }, json })),
    onSuccess: invalidate,
  });
}

/** Deleting a movement accepted from the inbox sends its charge back there, so that is read again too. */
export function useDeleteTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.transactions[':id'].$delete({ param: { id } })),
    onSuccess: ({ backInInbox }) => {
      void invalidateFor(queryClient, 'money');
      if (backInInbox) void invalidateFor(queryClient, 'bankSync');
    },
  });
}

/** Marks or unmarks many movements in one write; refreshes every report like any other write. */
export function useSetTransactionsExcluded() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (json: SetTransactionsExcludedInput) => unwrap(api.api.transactions.exclusion.$post({ json })),
    onSuccess: invalidate,
  });
}

/** Moves many movements to another category in one write, one category per kind (#175). */
export function useSetTransactionsCategory() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (json: SetTransactionsCategoryInput) => unwrap(api.api.transactions.category.$post({ json })),
    onSuccess: invalidate,
  });
}

/**
 * One movement plus the source on the other side, or the two movements that are each other's half.
 * The hook lives here because the conversion is a movement's, and `transfers/` comes later in the
 * dependency order (`features/boundaries.test.ts`), so this feature cannot import its hooks.
 */
export function useConvertToTransfer() {
  const invalidate = useInvalidateTransactions();
  return useMutation({
    mutationFn: async (json: ConvertToTransferInput) => unwrap(api.api.transfers.convert.$post({ json })),
    onSuccess: invalidate,
  });
}

export type ImportInput = InferRequestType<typeof api.api.transactions.import.$post>['json'];
export type ImportView = InferResponseType<typeof api.api.transactions.import.$post, 200>;

/** The dry run of a statement import: what would be recorded, duplicates included. */
export function useImportPreview(input: ImportInput | null) {
  return useQuery({
    queryKey: [queryKeys.importPreview, input],
    queryFn: async () => unwrap(api.api.transactions.import.$post({ json: input! }, asRead())),
    enabled: input !== null,
  });
}

/** The real import: the same rows with `dryRun: false`. */
export function useImportTransactions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: ImportInput) => unwrap(api.api.transactions.import.$post({ json })),
    onSuccess: ({ settledIncomes }) => {
      void invalidateFor(queryClient, 'money');
      settledIncomesToast(queryClient, settledIncomes);
    },
    // A refused import means the preview is out of date: a bill it offered was paid meanwhile (#171).
    onError: () => queryClient.invalidateQueries({ queryKey: [queryKeys.importPreview] }),
  });
}
