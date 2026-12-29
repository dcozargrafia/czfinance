import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type Budget = InferResponseType<typeof api.api.budgets.$get, 200>[number];
/** What saving a budget answers: the category and the currency say where it shows. */
export type SavedBudget = InferResponseType<typeof api.api.budgets.$post, 201>;
export type NewBudget = InferRequestType<typeof api.api.budgets.$post>['json'];

export const budgetsQuery = queryOptions({
  queryKey: [queryKeys.budgets],
  queryFn: async () => unwrap(api.api.budgets.$get()),
});

export function useBudgets() {
  return useQuery(budgetsQuery);
}

export function useSetBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: NewBudget) => unwrap(api.api.budgets.$post({ json })),
    onSuccess: () => invalidateFor(queryClient, 'budgets'),
  });
}

export function useDeleteBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.budgets[':id'].$delete({ param: { id } })),
    onSuccess: () => invalidateFor(queryClient, 'budgets'),
  });
}
