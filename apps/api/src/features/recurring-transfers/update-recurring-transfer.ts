import { and, eq, max } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import { openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceColumns, sourceKey } from '../accounts/source';
import { changesSchedule, editedSchedule, latestDate } from '../recurring-expenses/edit-schedule';
import { sameSchedule } from '../recurring-expenses/same-schedule';
import { transfer } from '../transfers/transfer.schema';
import { loadRecurringTransfer, sideOf } from './confirm-recurring-transfer';
import { createRecurringTransferInput } from './create-recurring-transfer';
import { recurringTransfer } from './recurring-transfer.schema';

type Item = typeof recurringTransfer.$inferSelect;

export const updateRecurringTransferToolInput = createRecurringTransferInput
  .omit({ startsOn: true, currency: true })
  .partial()
  .extend({
    id: z.string().min(1),
    nextDueOn: isoDate
      .optional()
      .describe('Next due date, YYYY-MM-DD, later than the last one settled; the later ones count from it'),
  });

export const updateRecurringTransferInput = updateRecurringTransferToolInput.omit({ id: true }).extend({
  /** The next due date the edit was made on: a date settled elsewhere since then refuses the edit. */
  expectedDueOn: isoDate.optional(),
});

export type UpdateRecurringTransferInput = z.infer<typeof updateRecurringTransferInput>;

/** Both sides after the edit, under the rules of a new one: two different sources in one currency. */
async function editedSides(db: Db, userId: string, item: Item, patch: UpdateRecurringTransferInput) {
  if (!patch.from && !patch.to) return {};
  const [from, to] = await Promise.all([
    resolveSource(db, userId, patch.from ?? sideOf(item.fromProductId, item.fromCashWalletId)),
    resolveSource(db, userId, patch.to ?? sideOf(item.toProductId, item.toCashWalletId)),
  ]);
  if (sourceKey(from.ref) === sourceKey(to.ref)) throw new AppError('same_source');
  if (from.currency !== to.currency) throw new AppError('invalid_input', 400);
  // The old figure means something else in another currency.
  if (from.currency !== item.currency && patch.amountCents === undefined) throw new AppError('amount_required');
  const origin = sourceColumns(from.ref);
  const destination = sourceColumns(to.ref);
  return {
    currency: from.currency,
    fromProductId: origin.productId,
    fromCashWalletId: origin.cashWalletId,
    toProductId: destination.productId,
    toCashWalletId: destination.cashWalletId,
  };
}

async function lastSettledOn(db: Db, userId: string, item: Item) {
  const booked = await db
    .select({ on: max(transfer.paidDueOn) })
    .from(transfer)
    .where(and(eq(transfer.userId, userId), eq(transfer.recurringTransferId, item.id)))
    .get();
  return latestDate(booked?.on, item.skippedOn);
}

/** Corrects a recurring transfer. The transfers it already booked keep their amount, accounts and link. */
export async function updateRecurringTransfer(db: Db, userId: string, id: string, patch: UpdateRecurringTransferInput) {
  const item = await loadRecurringTransfer(db, userId, id);
  const moves = changesSchedule(item, patch);
  if (moves && patch.expectedDueOn && patch.expectedDueOn !== item.nextDueOn)
    throw new AppError('recurring_changed', 409);
  const fields: Partial<Item> = {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.amountCents === undefined ? {} : { amountCents: patch.amountCents }),
    ...(await editedSides(db, userId, item, patch)),
    ...(moves ? editedSchedule(item, patch, await lastSettledOn(db, userId, item)) : {}),
  };
  if (Object.keys(fields).length === 0) return { id, nextDueOn: item.nextDueOn };
  const update = db
    .update(recurringTransfer)
    .set(fields)
    .where(
      and(
        eq(recurringTransfer.id, id),
        eq(recurringTransfer.userId, userId),
        moves ? sameSchedule(recurringTransfer, item) : undefined,
      ),
    )
    .returning({ nextDueOn: recurringTransfer.nextDueOn });
  const [, [saved]] = await db.batch([
    openSourcesGuard(db, userId, {
      sources: [
        patch.from ?? sideOf(item.fromProductId, item.fromCashWalletId),
        patch.to ?? sideOf(item.toProductId, item.toCashWalletId),
      ],
    }),
    update,
  ]);
  if (!saved) throw new AppError('recurring_changed', 409);
  return { id, nextDueOn: saved.nextDueOn };
}
