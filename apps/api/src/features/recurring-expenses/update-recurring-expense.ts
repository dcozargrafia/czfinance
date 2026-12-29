import { and, eq, max } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import { toCents } from '../../shared/money';
import { openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceColumns, sourceKey, sourceRefOf } from '../accounts/source';
import { assertCurrencyEnabled } from '../settings/get-settings';
import { chargeCurrency } from '../transactions/create-transaction';
import { transaction } from '../transactions/transaction.schema';
import { loadRecurringExpense } from './confirm-recurring-expense';
import { assertExpenseCategory, createRecurringExpenseInput } from './create-recurring-expense';
import { changesSchedule, editedSchedule, latestDate } from './edit-schedule';
import { recurringExpense } from './recurring-expense.schema';
import { sameSchedule } from './same-schedule';

type Item = typeof recurringExpense.$inferSelect;

export const updateRecurringExpenseToolInput = createRecurringExpenseInput
  .omit({ startsOn: true, linkMovements: true })
  .partial()
  .extend({
    id: z.string().min(1),
    nextDueOn: isoDate
      .optional()
      .describe('Next due date, YYYY-MM-DD, later than the last one paid or skipped; the later ones count from it'),
  });

export const updateRecurringExpenseInput = updateRecurringExpenseToolInput.omit({ id: true }).extend({
  /** The next due date the edit was made on: a date settled elsewhere since then refuses the edit. */
  expectedDueOn: isoDate.optional(),
});

export type UpdateRecurringExpenseInput = z.infer<typeof updateRecurringExpenseInput>;

/** The account and the currency after the edit, both checked against what the user owns. */
async function editedSource(db: Db, userId: string, item: Item, patch: UpdateRecurringExpenseInput) {
  if (!patch.source && !patch.currency) return {};
  const current = sourceRefOf(item);
  const source = await resolveSource(db, userId, patch.source ?? current);
  const sameSource = sourceKey(source.ref) === sourceKey(current);
  const currency = chargeCurrency(source, patch.currency ?? (sameSource ? item.currency : undefined));
  if (currency !== item.currency) {
    if (currency !== source.currency) await assertCurrencyEnabled(db, userId, currency);
    // The old figure means something else in another currency.
    if (patch.amount === undefined) throw new AppError('amount_required');
  }
  return { ...sourceColumns(source.ref), currency };
}

async function lastSettledOn(db: Db, userId: string, item: Item) {
  const paid = await db
    .select({ on: max(transaction.paidDueOn) })
    .from(transaction)
    .where(and(eq(transaction.userId, userId), eq(transaction.recurringExpenseId, item.id)))
    .get();
  return latestDate(paid?.on, item.skippedOn);
}

/**
 * Corrects a recurring expense. Only what is still to come changes: the movements already recorded
 * keep their amount, their account and their link.
 */
export async function updateRecurringExpense(db: Db, userId: string, id: string, patch: UpdateRecurringExpenseInput) {
  const item = await loadRecurringExpense(db, userId, id);
  const moves = changesSchedule(item, patch);
  if (moves && patch.expectedDueOn && patch.expectedDueOn !== item.nextDueOn)
    throw new AppError('recurring_changed', 409);
  if (patch.categoryId) await assertExpenseCategory(db, userId, patch.categoryId);
  const fields: Partial<Item> = {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.amount === undefined ? {} : { amountCents: toCents(patch.amount) }),
    ...(patch.categoryId === undefined ? {} : { categoryId: patch.categoryId }),
    ...(await editedSource(db, userId, item, patch)),
    ...(moves ? editedSchedule(item, patch, await lastSettledOn(db, userId, item)) : {}),
  };
  if (Object.keys(fields).length === 0) return { id, nextDueOn: item.nextDueOn };
  const update = db
    .update(recurringExpense)
    .set(fields)
    .where(
      and(
        eq(recurringExpense.id, id),
        eq(recurringExpense.userId, userId),
        moves ? sameSchedule(recurringExpense, item) : undefined,
      ),
    )
    .returning({ nextDueOn: recurringExpense.nextDueOn });
  const [, [saved]] = await db.batch([
    openSourcesGuard(db, userId, { sources: [patch.source ?? sourceRefOf(item)] }),
    update,
  ]);
  if (!saved) throw new AppError('recurring_changed', 409);
  return { id, nextDueOn: saved.nextDueOn };
}
