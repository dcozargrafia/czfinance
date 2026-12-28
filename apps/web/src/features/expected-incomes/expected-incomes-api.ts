import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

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

export function useDeleteExpectedIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api.incomes[':id'].$delete({ param: { id } })),
    onSuccess: () => void invalidateFor(queryClient, 'expectedIncomes'),
  });
}
