import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { startOfDayIn } from '../../shared/day-range';
import { isoDate, todayIn } from '../../shared/dates';
import { AppError, found } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import { openSourcesGuard } from '../accounts/open-guard';
import { resolveSource } from '../accounts/source';
import type { PushEffects } from '../push/send-push';
import { reopenedDueDate } from '../recurring-expenses/next-due-date';
import { sameSchedule } from '../recurring-expenses/same-schedule';
import { requireSettings } from '../settings/get-settings';
import { transaction } from '../transactions/transaction.schema';
import { transferRows, type CreateTransferInput } from '../transfers/create-transfer';
import { transfer } from '../transfers/transfer.schema';
import { advanceRecurringTransfer } from './advance';
import { recurringTransfer } from './recurring-transfer.schema';

export const confirmRecurringTransferInput = z.object({
  id: z.string().min(1),
  amountCents: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Integer cents, positive; defaults to the row's amount and never changes the row"),
});

export const skipRecurringTransferInput = z.object({ id: z.string().min(1) });

export const undoSkipRecurringTransferInput = z.object({
  id: z.string().min(1),
  dueOn: isoDate.describe('The skipped due date to bring back: `undoableSkip` in the list'),
});

export async function loadRecurringTransfer(db: Db, userId: string, id: string) {
  return found(
    await db
      .select()
      .from(recurringTransfer)
      .where(and(eq(recurringTransfer.id, id), eq(recurringTransfer.userId, userId)))
      .get(),
    'recurring_transfer_not_found',
  );
}

/** One side of the row as the transfer writer reads it; a card is never a side (S3). */
export const sideOf = (productId: string | null, cashWalletId: string | null) =>
  productId ? ({ type: 'product', id: productId } as const) : ({ type: 'cash_wallet', id: cashWalletId! } as const);

/**
 * The transfer this due date settles: the row's two sources, the amount for this occurrence
 * (S4: editable at confirm, the row keeps its default), booked at the start of today.
 */
async function transferInputFor(
  db: Db,
  userId: string,
  item: typeof recurringTransfer.$inferSelect,
  amountCents: number,
): Promise<CreateTransferInput> {
  const from = sideOf(item.fromProductId, item.fromCashWalletId);
  const to = sideOf(item.toProductId, item.toCashWalletId);
  const [origin, destination] = await Promise.all([resolveSource(db, userId, from), resolveSource(db, userId, to)]);
  const timeZone = (await requireSettings(db, userId)).timezone;
  return {
    from,
    to,
    amount: fromCents(amountCents),
    // A transfer booked by hand happened today, in the user's own timezone.
    sentAt: startOfDayIn(timeZone, todayIn(timeZone)).toISOString(),
    // The money never left the bank only when both sides are in the same currency at the same bank;
    // a cash wallet has no bank, so a leg through cash or another bank waits to be received.
    inTransit: !(origin.currency === destination.currency && origin.bankId === destination.bankId),
  };
}

/** Books the due transfer between the row's two sources and moves to the next due date (S1, S4). */
export async function confirmRecurringTransfer(
  db: Db,
  userId: string,
  input: z.infer<typeof confirmRecurringTransferInput>,
  effects?: PushEffects,
) {
  const item = await loadRecurringTransfer(db, userId, input.id);
  const id = crypto.randomUUID();
  const { values, linked } = await transferRows(
    db,
    userId,
    id,
    await transferInputFor(db, userId, item, input.amountCents ?? item.amountCents),
  );
  // The date moves first, so a second click finds it already moved and stops. If the transfer then
  // fails, the date goes back where it was: the due date waits to be confirmed again.
  const next = await advanceRecurringTransfer(db, userId, item);
  try {
    const insertTransfer = db
      .insert(transfer)
      .values({ ...values, recurringTransferId: item.id, paidDueOn: item.nextDueOn });
    // One batch: the transfer and its linked entries are written together or not at all.
    await db.batch([
      openSourcesGuard(db, userId, {
        sources: [sideOf(item.fromProductId, item.fromCashWalletId), sideOf(item.toProductId, item.toCashWalletId)],
      }),
      insertTransfer,
      ...(linked.length ? [db.insert(transaction).values(linked)] : []),
    ]);
    await effects?.notify('transfer');
    return { transferId: id, nextDueOn: next };
  } catch (error) {
    await db
      .update(recurringTransfer)
      .set({ nextDueOn: item.nextDueOn })
      .where(and(eq(recurringTransfer.id, item.id), eq(recurringTransfer.nextDueOn, next)));
    throw error;
  }
}

export async function skipRecurringTransfer(db: Db, userId: string, input: z.infer<typeof skipRecurringTransferInput>) {
  const item = await loadRecurringTransfer(db, userId, input.id);
  const nextDueOn = await advanceRecurringTransfer(db, userId, item, { skippedOn: item.nextDueOn });
  return { nextDueOn, skippedOn: item.nextDueOn };
}

/** Brings a skipped due date back, while it is still the last one settled. */
export async function undoSkipRecurringTransfer(
  db: Db,
  userId: string,
  input: z.infer<typeof undoSkipRecurringTransferInput>,
) {
  const item = await loadRecurringTransfer(db, userId, input.id);
  if (item.skippedOn !== input.dueOn || !reopenedDueDate(item, input.dueOn))
    throw new AppError('recurring_skip_not_undoable', 409);
  const restored = await db
    .update(recurringTransfer)
    .set({ nextDueOn: input.dueOn, skippedOn: null })
    .where(
      and(
        eq(recurringTransfer.id, item.id),
        eq(recurringTransfer.userId, userId),
        sameSchedule(recurringTransfer, item),
        eq(recurringTransfer.skippedOn, input.dueOn),
      ),
    )
    .returning({ nextDueOn: recurringTransfer.nextDueOn });
  // Another device undid it, or settled the next one, between the read and the write.
  if (restored.length === 0) throw new AppError('recurring_skip_not_undoable', 409);
  return { nextDueOn: input.dueOn };
}
