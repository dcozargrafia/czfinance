import { useQuery } from '@tanstack/react-query';
import type { InferResponseType } from 'hono/client';
import { api, unwrap } from '#/shared/api';
import { queryKeys } from '#/shared/query-keys';

export type Calendar = InferResponseType<typeof api.api.calendar.$get, 200>;

/** Per day: what moved, what falls due, the card payments and the incomes expected, worked out by the API in the user's timezone. */
export function useCalendar(range: { from: string; to: string }) {
  return useQuery({
    queryKey: [queryKeys.calendar, range],
    queryFn: async () => unwrap(api.api.calendar.$get({ query: range })),
    placeholderData: (previous) => previous,
  });
}
