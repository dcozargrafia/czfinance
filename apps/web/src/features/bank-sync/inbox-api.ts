import { queryOptions, skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { settledIncomesToast } from '#/features/expected-incomes/expected-incomes-api';
import { api, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';
import { INBOX_STEP } from './inbox-shown';

export type Inbox = InferResponseType<(typeof api.api)['bank-sync']['inbox']['$get'], 200>;
export type InboxGroup = Inbox['groups'][number];
export type InboxRow = InboxGroup['rows'][number];
export type InboxPair = Inbox['pairs'][number];
export type AcceptInput = InferRequestType<(typeof api.api)['bank-sync']['inbox']['accept']['$post']>['json'];
export type AcceptResult = InferResponseType<(typeof api.api)['bank-sync']['inbox']['accept']['$post'], 200>;
export type SkipReason = AcceptResult['skipped'][number]['reason'];
export type AcceptPairInput = InferRequestType<(typeof api.api)['bank-sync']['inbox']['accept-pair']['$post']>['json'];
export type AcceptTransferInput = InferRequestType<
  (typeof api.api)['bank-sync']['inbox']['accept-transfer']['$post']
>['json'];
export type AcceptIntoTransferInput = InferRequestType<
  (typeof api.api)['bank-sync']['inbox']['accept-into-transfer']['$post']
>['json'];

const inboxKey = queryKeys.bankSync;

/** What waits for review: the pending rows of each account, with the transfer suggestions. */
export const inboxQuery = queryOptions({
  queryKey: [inboxKey, 'inbox'],
  queryFn: async () => unwrap(api.api['bank-sync'].inbox.$get()),
});

export function useInbox() {
  return useQuery(inboxQuery);
}

const shownKey = [inboxKey, 'inbox-shown'];

/**
 * How many rows the page shows. It lives in the query cache, next to the rows and for as long, so Back
 * finds the page as long as it was left: that is how Movements keeps its pages.
 */
export function useInboxLimit() {
  const queryClient = useQueryClient();
  const { data: limit = INBOX_STEP } = useQuery<number>({ queryKey: shownKey, queryFn: skipToken });
  const showMore = () => queryClient.setQueryData<number>(shownKey, (current = INBOX_STEP) => current + INBOX_STEP);
  return { limit, showMore };
}

/** How many rows wait: the number the navigation shows on every page. */
export const inboxCountQuery = queryOptions({
  queryKey: [inboxKey, 'inbox-count'],
  queryFn: async () => unwrap(api.api['bank-sync'].inbox.count.$get()),
});

export function useInboxCount(enabled = true) {
  return useQuery({ ...inboxCountQuery, enabled });
}

/** Booking rows writes movements, so both the ledger and the inbox are stale. */
function useInboxChanged() {
  const queryClient = useQueryClient();
  return () => {
    void invalidateFor(queryClient, 'money');
    void invalidateFor(queryClient, 'bankSync');
  };
}

/** Books the chosen rows through the statement import. */
export function useAcceptRows() {
  const invalidate = useInboxChanged();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (json: AcceptInput) => unwrap(api.api['bank-sync'].inbox.accept.$post({ json })),
    onSuccess: ({ settledIncomes }) => {
      invalidate();
      settledIncomesToast(queryClient, settledIncomes);
    },
    // A refused accept means the inbox is out of date: a bill it offered was paid meanwhile (#171).
    onError: invalidate,
  });
}

/** Leaves the chosen rows out for good. */
export function useDismissRows() {
  const invalidate = useInboxChanged();
  return useMutation({
    mutationFn: async (json: AcceptInput) => unwrap(api.api['bank-sync'].inbox.dismiss.$post({ json })),
    onSuccess: invalidate,
  });
}

/** Books the two halves of a transfer between own accounts as one transfer (D3). */
export function useAcceptPair() {
  const invalidate = useInboxChanged();
  return useMutation({
    mutationFn: async (json: AcceptPairInput) => unwrap(api.api['bank-sync'].inbox['accept-pair'].$post({ json })),
    onSuccess: invalidate,
  });
}

/** Books one waiting row as one side of a transfer, with the other side picked by hand (S1a). */
export function useAcceptTransfer() {
  const invalidate = useInboxChanged();
  return useMutation({
    mutationFn: async (json: AcceptTransferInput) =>
      unwrap(api.api['bank-sync'].inbox['accept-transfer'].$post({ json })),
    onSuccess: invalidate,
  });
}

/** Carries the leg a later sync brought into the transfer that already holds its other one (S3). */
export function useAcceptIntoTransfer() {
  const invalidate = useInboxChanged();
  return useMutation({
    mutationFn: async (json: AcceptIntoTransferInput) =>
      unwrap(api.api['bank-sync'].inbox['accept-into-transfer'].$post({ json })),
    onSuccess: invalidate,
  });
}
