import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query';
import type { InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { INVALIDATION_DRIVEN_STALE_MS } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

/** Derived from every movement; a write refreshes them through `invalidateFor`. */
const SPENDING_STALE_MS = INVALIDATION_DRIVEN_STALE_MS;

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
  // Another month dims the figures on screen instead of blanking them.
  return useQuery({ ...categorySpendingQuery(month), placeholderData: keepPreviousData });
}

export type SpendingHistory = InferResponseType<typeof api.api.spending.history.$get, 200>;
/** A row of the history: its month so far, its average and each earlier month. */
export type SpendingFigures = SpendingHistory['currencies'][number]['total'];

/** Each category's current month beside its average of the `months` complete ones before it. */
export function useSpendingHistory(months: number) {
  return useQuery({
    queryKey: [queryKeys.categorySpending, 'history', months],
    queryFn: async () => unwrap(api.api.spending.history.$get({ query: { months } })),
    staleTime: SPENDING_STALE_MS,
    // Another period moves the bars of the chart instead of replacing the page with a skeleton.
    placeholderData: keepPreviousData,
  });
}
