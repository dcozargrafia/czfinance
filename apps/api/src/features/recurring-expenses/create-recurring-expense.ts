import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, todayIn } from '../../shared/dates';
import { AppError, found } from '../../shared/errors';
import { currencyCode, moneyAmount, toCents } from '../../shared/money';
import { resolveSource, sourceColumns, sourceRef } from '../accounts/source';
import { category } from '../categories/category.schema';
import { counterparty } from '../counterparties/counterparty.schema';
import { assertCurrencyEnabled, requireSettings } from '../settings/get-settings';
import { chargeCurrency } from '../transactions/create-transaction';
import { transaction } from '../transactions/transaction.schema';
import { FREQUENCIES, recurringExpense } from './recurring-expense.schema';

export const createRecurringExpenseInput = z.object({
  name: z.string().trim().min(1).max(80),
  amount: moneyAmount.describe('Expected decimal amount (not cents); it can change at each confirmation'),
  source: sourceRef,
  currency: currencyCode.optional().describe('Credit cards only, as in create_transaction'),
  categoryId: z.string().min(1),
  counterpartyId: z.string().min(1).optional(),
  frequency: z.enum(FREQUENCIES),
  startsOn: isoDate.optional().describe('First due date, YYYY-MM-DD; defaults to today (user timezone)'),
  linkMovements: z
    .array(z.string().min(1).max(100))
    .max(200)
    .optional()
    .describe('Past movements to link to the new expense, as when turning a detected subscription into one'),
});

export async function createRecurringExpense(
  db: Db,
  userId: string,
  input: z.infer<typeof createRecurringExpenseInput>,
) {
  const [settings, source] = await Promise.all([requireSettings(db, userId), resolveSource(db, userId, input.source)]);
  const currency = chargeCurrency(source, input.currency);
  if (currency !== source.currency) await assertCurrencyEnabled(db, userId, currency);

  const categoryRow = found(
    await db
      .select({ kind: category.kind })
      .from(category)
      .where(and(eq(category.id, input.categoryId), eq(category.userId, userId)))
      .get(),
    'category_not_found',
  );
  if (categoryRow.kind !== 'expense') throw new AppError('category_kind_mismatch');
  if (input.counterpartyId) {
    found(
      await db
        .select({ id: counterparty.id })
        .from(counterparty)
        .where(and(eq(counterparty.id, input.counterpartyId), eq(counterparty.userId, userId)))
        .get(),
      'counterparty_not_found',
    );
  }

  const startsOn = input.startsOn ?? todayIn(settings.timezone);
  const insertedId = crypto.randomUUID();
  const values = {
    id: insertedId,
    userId,
    name: input.name,
    amountCents: toCents(input.amount),
    currency,
    ...sourceColumns(source.ref),
    categoryId: input.categoryId,
    counterpartyId: input.counterpartyId,
    frequency: input.frequency,
    startsOn,
    nextDueOn: startsOn,
  };
  // Linking only ever touches the caller's own unlinked expenses; any other id is ignored silently.
  const movementIds = [...new Set(input.linkMovements ?? [])];
  const link = db
    .update(transaction)
    .set({ recurringExpenseId: insertedId })
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, 'expense'),
        inArray(transaction.id, movementIds),
        isNull(transaction.recurringExpenseId),
      ),
    );
  if (movementIds.length === 0) await db.insert(recurringExpense).values(values);
  else await db.batch([db.insert(recurringExpense).values(values), link]);

  const linked = await db
    .select({ id: transaction.id })
    .from(transaction)
    .where(and(eq(transaction.userId, userId), eq(transaction.recurringExpenseId, insertedId)));
  return { id: insertedId, nextDueOn: startsOn, linkedMovements: linked.length };
}
