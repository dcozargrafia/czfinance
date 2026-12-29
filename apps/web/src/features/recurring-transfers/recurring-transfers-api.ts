import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InferRequestType, InferResponseType } from 'hono/client';
import { z } from 'zod';
import { ApiError, api, asRead, unwrap } from '#/shared/api';
import { invalidateFor } from '#/shared/invalidation';
import { queryKeys } from '#/shared/query-keys';

export type RecurringTransfer = InferResponseType<(typeof api.api)['recurring-transfers']['$get'], 200>[number];
export type NewRecurringTransfer = InferRequestType<(typeof api.api)['recurring-transfers']['$post']>['json'];
export type RecurringTransferPatch = InferRequestType<(typeof api.api)['recurring-transfers'][':id']['$patch']>['json'];
export type NewRecurringConversion = InferRequestType<
  (typeof api.api)['recurring-transfers']['from-expense'][':id']['$post']
>['json'];

/** The API takes and answers integer cents; the screens hold the amount the user types. */
const cents = (amount: number) => Math.round(amount * 100);

// Its own second segment under the transfers root, so a write that refreshes transfers refreshes it too.
export const recurringTransfersQuery = queryOptions({
  queryKey: [queryKeys.transfers, 'recurring'],
  queryFn: async () => unwrap(api.api['recurring-transfers'].$get()),
});

export function useRecurringTransfers() {
  return useQuery(recurringTransfersQuery);
}

/**
 * The due dates the user still has to decide on. The API lists every row and does not filter, so the
 * screen asks only for the ones that reached their day; a stopped one never shows.
 */
export const dueRecurringTransfers = (items: RecurringTransfer[], day: string) =>
  items.filter((item) => item.active && item.nextDueOn <= day);

/** What "convert them too" will rewrite, shown before the user confirms it. */
export type ConversionPreview = { movements: number; totalCents: number; currency: string };

/** The preview of one destination for one expense: the dialog reads it and a refusal reads it again. */
export const conversionPreviewKey = (id: string, destinationKey: string) =>
  [queryKeys.transfers, 'recurring', 'conversion-preview', id, destinationKey] as const;

// The preview flag and its answer are a parallel backend slice; the shape is read from the wire
// instead of assumed, so an answer that neither carries it nor matches it shows as unavailable.
const conversionPreviewAnswer = z.object({
  preview: z.object({ movements: z.number().int().nonnegative(), totalCents: z.number().int(), currency: z.string() }),
});

/**
 * What converting a recurring expense's past movements would rewrite, without writing anything: the
 * route answers a `preview` flag on the conversion with the count, the total and its currency. A
 * rejection or an answer without that block means the deployment does not have it yet, and the
 * dialog says so rather than guessing a shape.
 */
export async function conversionPreview(
  id: string,
  to: { type: 'product' | 'cash_wallet'; id: string },
): Promise<ConversionPreview | undefined> {
  // The route's schema on this branch does not carry the preview flag yet, so the body travels
  // through a variable: the request is the one the settled shape reads, and it writes nothing.
  const body = { to, history: 'convert' as const, preview: true };
  try {
    const answer = await unwrap(
      api.api['recurring-transfers']['from-expense'][':id'].$post({ param: { id }, json: body }, asRead()),
    );
    const parsed = conversionPreviewAnswer.safeParse(answer);
    return parsed.success ? parsed.data.preview : undefined;
  } catch {
    return undefined;
  }
}

function useInvalidateRecurringTransfers() {
  const queryClient = useQueryClient();
  return () => void invalidateFor(queryClient, 'money');
}

export function useCreateRecurringTransfer() {
  const invalidate = useInvalidateRecurringTransfers();
  return useMutation({
    mutationFn: async (json: NewRecurringTransfer) => unwrap(api.api['recurring-transfers'].$post({ json })),
    onSuccess: invalidate,
  });
}

export function useUpdateRecurringTransfer() {
  const invalidate = useInvalidateRecurringTransfers();
  return useMutation({
    mutationFn: async ({ id, json }: { id: string; json: RecurringTransferPatch }) =>
      unwrap(api.api['recurring-transfers'][':id'].$patch({ param: { id }, json })),
    onSuccess: invalidate,
    // Another device settled or moved the date first: the list is stale, so read what it holds now.
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'recurring_changed') invalidate();
    },
  });
}

/** Books this due date's transfer (S4: the amount edited here is the one that moves). */
export function useConfirmRecurringTransfer() {
  const invalidate = useInvalidateRecurringTransfers();
  return useMutation({
    mutationFn: async ({ id, amount }: { id: string; amount: number }) =>
      unwrap(
        api.api['recurring-transfers'][':id'].confirm.$post({
          param: { id },
          json: { amountCents: cents(amount) },
        }),
      ),
    onSuccess: invalidate,
    // Another device confirmed this due date first: the list is stale, so read what it holds now.
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'recurring_transfer_already_confirmed') invalidate();
    },
  });
}

/** Moves to the next due date without recording anything. */
export function useSkipRecurringTransfer() {
  const invalidate = useInvalidateRecurringTransfers();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api['recurring-transfers'][':id'].skip.$post({ param: { id } })),
    onSuccess: invalidate,
  });
}

/** Brings the last skipped due date back. A refusal means the list is stale, so it is read again too. */
export function useUndoSkipRecurringTransfer() {
  const invalidate = useInvalidateRecurringTransfers();
  return useMutation({
    mutationFn: async ({ id, dueOn }: { id: string; dueOn: string }) =>
      unwrap(api.api['recurring-transfers'][':id']['undo-skip'].$post({ param: { id }, json: { dueOn } })),
    onSettled: invalidate,
  });
}

/**
 * Undoes a confirmation by deleting the transfer it booked. The hook lives here because `transfers/`
 * comes later in the dependency order.
 */
export function useUndoRecurringTransferConfirm() {
  const invalidate = useInvalidateRecurringTransfers();
  return useMutation({
    mutationFn: async (transferId: string) => unwrap(api.api.transfers[':id'].$delete({ param: { id: transferId } })),
    onSettled: invalidate,
  });
}

export function useDeleteRecurringTransfer() {
  const invalidate = useInvalidateRecurringTransfers();
  return useMutation({
    mutationFn: async (id: string) => unwrap(api.api['recurring-transfers'][':id'].$delete({ param: { id } })),
    onSuccess: invalidate,
  });
}

/** The route reads an id from an expense and answers with a transfer: the recurring expense becomes one. */
export function useConvertRecurringExpense() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateRecurringTransfers();
  return useMutation({
    mutationFn: async ({ id, ...json }: { id: string } & NewRecurringConversion) =>
      unwrap(api.api['recurring-transfers']['from-expense'][':id'].$post({ param: { id }, json })),
    onSuccess: invalidate,
    onError: (error) => {
      // The movements changed between the preview and the conversion, so nothing was converted and the
      // count the user is looking at is stale: read it again before they retry.
      if (error instanceof ApiError && error.code === 'recurring_conversion_history_changed') {
        void queryClient.invalidateQueries({
          queryKey: [queryKeys.transfers, 'recurring', 'conversion-preview'],
        });
      }
    },
  });
}
