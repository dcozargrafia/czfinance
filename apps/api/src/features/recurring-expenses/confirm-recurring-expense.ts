import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, isoDateTime } from '../../shared/dates';
import { AppError, failedWith, found } from '../../shared/errors';
import { fromCents, moneyAmount } from '../../shared/money';
import { openSourcesGuard } from '../accounts/open-guard';
import { sourceRefOf } from '../accounts/source';
import type { PushEffects } from '../push/send-push';
import { toTransactionView, transactionValues } from '../transactions/create-transaction';
import { transaction } from '../transactions/transaction.schema';
import { advanceBill } from './bill-payments';
import { nextDueDate, reopenedDueDate } from './next-due-date';
import { recurringExpense } from './recurring-expense.schema';
import { isScheduleGuard, sameSchedule } from './same-schedule';

export const confirmRecurringExpenseInput = z.object({
  id: z.string().min(1),
  amount: moneyAmount.optional().describe('Real amount (decimal, not cents); defaults to the expected amount'),
  primaryAmount: moneyAmount.optional().describe('Card charge in a foreign currency: value in the card currency'),
  occurredAt: isoDateTime.optional().describe('Defaults to now'),
});

export const skipRecurringExpenseInput = z.object({ id: z.string().min(1) });

export const undoSkipRecurringExpenseInput = z.object({
  id: z.string().min(1),
  dueOn: isoDate.describe('The skipped due date to bring back: `undoableSkip` in the list'),
});

export async function loadRecurringExpense(db: Db, userId: string, id: string) {
  return found(
    await db
      .select()
      .from(recurringExpense)
      .where(and(eq(recurringExpense.id, id), eq(recurringExpense.userId, userId)))
      .get(),
    'recurring_not_found',
  );
}

/** Skips the due date only if nobody else settled it first (guards a double click). */
async function advance(
  db: Db,
  userId: string,
  item: typeof recurringExpense.$inferSelect,
  mark: { skippedOn: string },
) {
  const next = nextDueDate(item.startsOn, item.nextDueOn, item.frequency);
  const advanced = await db
    .update(recurringExpense)
    .set({ nextDueOn: next, ...mark })
    .where(
      and(eq(recurringExpense.id, item.id), eq(recurringExpense.userId, userId), sameSchedule(recurringExpense, item)),
    )
    .returning({ nextDueOn: recurringExpense.nextDueOn });
  // Somebody else moved it already: this skip is not the one that counts.
  if (advanced.length === 0) throw new AppError('recurring_already_confirmed', 409);
  return next;
}

/** Records this occurrence as a real expense and moves to the next due date (design D11). */
export async function confirmRecurringExpense(
  db: Db,
  userId: string,
  input: z.infer<typeof confirmRecurringExpenseInput>,
  effects?: PushEffects,
) {
  const item = await loadRecurringExpense(db, userId, input.id);
  const values = await transactionValues(db, userId, {
    type: 'expense',
    amount: input.amount ?? fromCents(item.amountCents),
    source: sourceRefOf(item),
    currency: item.currency,
    primaryAmount: input.primaryAmount,
    categoryId: item.categoryId,
    title: item.name,
    occurredAt: input.occurredAt,
  });
  const next = nextDueDate(item.startsOn, item.nextDueOn, item.frequency);
  // One batch: the date moves and the expense is recorded together, or neither is.
  const [, , [row]] = await db
    .batch([
      openSourcesGuard(db, userId, { sources: [sourceRefOf(item)] }),
      advanceBill(db, userId, { ...item, from: item.nextDueOn, to: next }),
      db
        .insert(transaction)
        .values({ userId, ...values, recurringExpenseId: item.id, paidDueOn: item.nextDueOn })
        .returning(),
    ])
    .catch(async (error: unknown) => {
      // Somebody else moved it already: this confirmation is not the one that counts.
      if (isScheduleGuard(error)) throw new AppError('recurring_already_confirmed', 409);
      // Deleted since it was read, so the expense had nothing to point at: this answers not found.
      if (failedWith(error, /FOREIGN KEY constraint failed/)) await loadRecurringExpense(db, userId, item.id);
      throw error;
    });
  const result = { transaction: toTransactionView(row!), nextDueOn: next };
  await effects?.notify('expense');
  await effects?.checkBudgets([result.transaction.categoryId]);
  return result;
}

export async function skipRecurringExpense(db: Db, userId: string, input: z.infer<typeof skipRecurringExpenseInput>) {
  const item = await loadRecurringExpense(db, userId, input.id);
  const nextDueOn = await advance(db, userId, item, { skippedOn: item.nextDueOn });
  return { nextDueOn, skippedOn: item.nextDueOn };
}

/** Brings a skipped due date back, while it is still the last one settled. */
export async function undoSkipRecurringExpense(
  db: Db,
  userId: string,
  input: z.infer<typeof undoSkipRecurringExpenseInput>,
) {
  const item = await loadRecurringExpense(db, userId, input.id);
  if (item.skippedOn !== input.dueOn || !reopenedDueDate(item, input.dueOn))
    throw new AppError('recurring_skip_not_undoable', 409);
  const restored = await db
    .update(recurringExpense)
    .set({ nextDueOn: input.dueOn, skippedOn: null })
    .where(
      and(
        eq(recurringExpense.id, item.id),
        eq(recurringExpense.userId, userId),
        sameSchedule(recurringExpense, item),
        eq(recurringExpense.skippedOn, input.dueOn),
      ),
    )
    .returning({ nextDueOn: recurringExpense.nextDueOn });
  // Another device undid it, or settled the next one, between the read and the write.
  if (restored.length === 0) throw new AppError('recurring_skip_not_undoable', 409);
  return { nextDueOn: input.dueOn };
}

export async function deleteRecurringExpense(db: Db, userId: string, id: string) {
  await loadRecurringExpense(db, userId, id);
  await db.delete(recurringExpense).where(eq(recurringExpense.id, id));
  return { id };
}
