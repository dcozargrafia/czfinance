import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { ApiError, api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type RecurringExpense = InferResponseType<(typeof api.api)['recurring-expenses']['$get'], 200>[number];
export type NewRecurringExpense = InferRequestType<(typeof api.api)['recurring-expenses']['$post']>['json'];
export type RecurringExpensePatch = InferRequestType<(typeof api.api)['recurring-expenses'][':id']['$patch']>['json'];
export type SubscriptionSuggestion = InferResponseType<
  (typeof api.api)['recurring-expenses']['suggestions']['$get'],
  200
>[number];

export const recurringExpensesQuery = (pending = false) =>
  queryOptions({
    queryKey: [queryKeys.recurringExpenses, pending],
    queryFn: async () => unwrap(api.api['recurring-expenses'].$get({ query: { pending } })),
  });

export function useRecurringExpenses(pending = false) {
  return useQuery(recurringExpensesQuery(pending));
}

// Its own second segment under the recurring root, so a write that refreshes recurring reads refreshes it too.
const suggestionsKey = [queryKeys.recurringExpenses, 'suggestions'] as const;

/** Repeated unlinked charges the API proposes as subscriptions, newest first. */
export const subscriptionSuggestionsQuery = queryOptions({
  queryKey: suggestionsKey,
  queryFn: async () => unwrap(api.api['recurring-expenses'].suggestions.$get()),
});

export function useSubscriptionSuggestions() {
  return useQuery(subscriptionSuggestionsQuery);
}

function useInvalidateRecurring() {
  const queryClient = useQueryClient();
  return () => void invalidateFor(queryClient, 'money');
}

export function useCreateRecurringExpense() {
  const invalidate = useInvalidateRecurring();
  return useMutation({
    mutationFn: async (json: NewRecurringExpense) => unwrap(api.api['recurring-expenses'].$post({ json })),
    onSuccess: invalidate,
  });
}

export function useUpdateRecurringExpense() {
  const invalidate = useInvalidateRecurring();
  return useMutation({
    mutationFn: async ({ id, json }: { id: string; json: RecurringExpensePatch }) =>
      unwrap(api.api['recurring-expenses'][':id'].$patch({ param: { id }, json })),
    onSuccess: invalidate,
    // Another device settled or moved the date first: the list is stale, so read what it holds now.
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'recurring_changed') invalidate();
    },
  });
}

/** Records this occurrence as a real expense (the "to confirm" inbox). */
export function useConfirmRecurring() {
  const invalidate = useInvalidateRecurring();
  return useMutation({
    mutationFn: async ({ id, amount, primaryAmount }: { id: string; amount?: number; primaryAmount?: number }) =>
      unwrap(api.api['recurring-expenses'][':id'].confirm.$post({ param: { id }, json: { amount, primaryAmount } })),
    onSuccess: invalidate,
  });
}

/** Skips this occurrence without recording anything. */
export function useSkipRecurring() {
  const invalidate = useInvalidateRecurring();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api['recurring-expenses'][':id'].skip.$post({ param: { id } })),
    onSuccess: invalidate,
  });
}

/** Brings the last skipped due date back. A refusal means the list is stale, so it is read again too. */
export function useUndoSkipRecurring() {
  const invalidate = useInvalidateRecurring();
  return useMutation({
    mutationFn: async ({ id, dueOn }: { id: string; dueOn: string }) =>
      unwrap(api.api['recurring-expenses'][':id']['undo-skip'].$post({ param: { id }, json: { dueOn } })),
    onSettled: invalidate,
  });
}

/** Remembers a dismissal for good: only the suggestions list changes, nothing in the ledger. */
export function useDismissSubscriptionSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: { key: string }) =>
      unwrap(api.api['recurring-expenses'].suggestions.dismiss.$post({ json })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: suggestionsKey }),
  });
}

export function useDeleteRecurring() {
  const invalidate = useInvalidateRecurring();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api['recurring-expenses'][':id'].$delete({ param: { id } })),
    onSuccess: invalidate,
  });
}
