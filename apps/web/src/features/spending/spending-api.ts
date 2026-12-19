import { queryOptions, useQuery } from '@tanstack/react-query';
import type { InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { INVALIDATION_DRIVEN_STALE_MS } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

/** Derived from every movement; a write refreshes them through `invalidateFor`. */
const SPENDING_STALE_MS = INVALIDATION_DRIVEN_STALE_MS;

export type SafeToSpend = InferResponseType<(typeof api.api.spending)['safe-to-spend']['$get'], 200>;

export const safeToSpendQuery = queryOptions({
  queryKey: [queryKeys.safeToSpend],
  queryFn: async () => unwrap(api.api.spending['safe-to-spend'].$get()),
  staleTime: SPENDING_STALE_MS,
});

/** What the user may spend today, in their primary currency. */
export function useSafeToSpend(options?: { enabled?: boolean }) {
  return useQuery({ ...safeToSpendQuery, enabled: options?.enabled ?? true });
}

export type Forecast = InferResponseType<typeof api.api.spending.forecast.$get, 200>;

export const forecastQuery = queryOptions({
  queryKey: [queryKeys.forecast],
  queryFn: async () => unwrap(api.api.spending.forecast.$get()),
  staleTime: SPENDING_STALE_MS,
});

/** The projected balance of each day until the end of the month. */
export function useForecast(options?: { enabled?: boolean }) {
  return useQuery({ ...forecastQuery, enabled: options?.enabled ?? true });
}

export type CategorySpending = InferResponseType<(typeof api.api.spending)['by-category']['$get'], 200>;

export const categorySpendingQuery = (month?: string) =>
  queryOptions({
    queryKey: [queryKeys.categorySpending, month ?? 'current'],
    queryFn: async () => unwrap(api.api.spending['by-category'].$get({ query: month ? { month } : {} })),
    staleTime: SPENDING_STALE_MS,
  });

/** What the expenses of a calendar month went to, per category and currency. */
export function useCategorySpending(month?: string) {
  return useQuery(categorySpendingQuery(month));
}
