import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { formatShortDay } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { queryKeys } from '#/shared/query-keys';
import { undoToast } from '#/shared/undo-toast';

export type ExpectedIncome = InferResponseType<typeof api.api.incomes.$get, 200>[number];
export type NewExpectedIncome = InferRequestType<typeof api.api.incomes.$post>['json'];

export type ExpectedIncomePatch = InferRequestType<(typeof api.api.incomes)[':id']['$patch']>['json'];

export const expectedIncomesQuery = queryOptions({
  queryKey: [queryKeys.expectedIncomes],
  queryFn: async () => unwrap(api.api.incomes.$get()),
});

export function useExpectedIncomes() {
  return useQuery(expectedIncomesQuery);
}

export function useCreateExpectedIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: NewExpectedIncome) => unwrap(api.api.incomes.$post({ json })),
    onSuccess: () => void invalidateFor(queryClient, 'expectedIncomes'),
  });
}

export function useUpdateExpectedIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, json }: { id: string; json: ExpectedIncomePatch }) =>
      unwrap(api.api.incomes[':id'].$patch({ param: { id }, json })),
    onSuccess: () => void invalidateFor(queryClient, 'expectedIncomes'),
  });
}

/** The recorded incomes that may be the one of the first date that waits. */
export function useArrivalCandidates({ id, nextOn }: Pick<ExpectedIncome, 'id' | 'nextOn'>) {
  return useQuery({
    queryKey: [queryKeys.expectedIncomes, 'candidates', id, nextOn],
    queryFn: async () =>
      unwrap(api.api.incomes[':id'].candidates.$get({ param: { id }, query: { dueOn: nextOn ?? undefined } })),
    // Read once per dialog: answering refreshes the rest, and by then this date takes no candidate.
    enabled: (query) => query.state.data === undefined,
    gcTime: 0,
  });
}

export function useArriveExpectedIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...json }: { id: string; transactionId: string; dueOn?: string }) =>
      unwrap(api.api.incomes[':id'].arrival.$post({ param: { id }, json })),
    onSuccess: (settled) => {
      void invalidateFor(queryClient, 'expectedIncomes');
      settledIncomesToast(queryClient, [settled]);
    },
  });
}

export function useSkipExpectedIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, dueOn }: { id: string; dueOn?: string }) =>
      unwrap(api.api.incomes[':id'].skip.$post({ param: { id }, json: { dueOn } })),
    onSuccess: () => void invalidateFor(queryClient, 'expectedIncomes'),
  });
}

/** Asks about an answered date again: a skip taken back, or an income that was not the one. */
export function useReopenExpectedIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: { id: string; dueOn: string }) => reopen(json),
    onSuccess: () => void invalidateFor(queryClient, 'expectedIncomes'),
  });
}

const reopen = ({ id, dueOn }: { id: string; dueOn: string }) =>
  unwrap(api.api.incomes[':id'].reopen.$post({ param: { id }, json: { dueOn } }));

type SettledIncome = InferResponseType<(typeof api.api.incomes)[':id']['arrival']['$post'], 200>;

/**
 * Says which expected incomes a write settled, with the way back: the app may have matched them by itself,
 * from a form, an import or the inbox. It waits a tick, so it stacks in front of the message of that write.
 */
export function settledIncomesToast(queryClient: QueryClient, settled: SettledIncome[]) {
  if (settled.length === 0) return;
  const incomes = settled.map(({ name, dueOn }) => `${name} (${formatShortDay(dueOn)})`).join(', ');
  setTimeout(() =>
    undoToast(m.incomes_settled({ incomes }), async () => {
      for (const { id, dueOn } of settled) await reopen({ id, dueOn });
      void invalidateFor(queryClient, 'expectedIncomes');
      return m.toast_recurring_undone();
    }),
  );
}

export function useDeleteExpectedIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.incomes[':id'].$delete({ param: { id } })),
    onSuccess: () => void invalidateFor(queryClient, 'expectedIncomes'),
  });
}
