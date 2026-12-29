import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { found } from '../../shared/errors';
import { currencyCode, fromCents, moneyAmount, toCents } from '../../shared/money';
import { category } from '../categories/category.schema';
import { assertCurrencyEnabled, requireSettings } from '../settings/get-settings';
import { budget } from './budget.schema';

export const setBudgetInput = z.object({
  categoryId: z.string().min(1).describe('The category the budget is for'),
  amount: moneyAmount.describe('What the category may spend in a month (decimal, not cents)'),
  currency: currencyCode
    .optional()
    .describe(
      "Defaults to the currency of the category's budget when it already has one, else to the user's primary currency",
    ),
});

/**
 * Sets the budget of a category. One budget per category: the new amount replaces the old one and
 * keeps its currency unless another is given. A changed budget may announce its thresholds again this
 * month; the same amount saved again may not.
 */
export async function setBudget(db: Db, userId: string, input: z.infer<typeof setBudgetInput>) {
  const settings = await requireSettings(db, userId);
  const owned = found(
    await db
      .select({ id: category.id })
      .from(category)
      .where(and(eq(category.id, input.categoryId), eq(category.userId, userId)))
      .get(),
    'category_not_found',
  );
  const current = await db
    .select({ currency: budget.currency })
    .from(budget)
    .where(and(eq(budget.userId, userId), eq(budget.categoryId, owned.id)))
    .get();
  const currency = input.currency ?? current?.currency ?? settings.primaryCurrency;
  // A budget outlives its currency being turned off, so changing its amount is still allowed.
  if (currency !== current?.currency) await assertCurrencyEnabled(db, userId, currency);
  const amountCents = toCents(input.amount);
  // Decided inside the write: in an upsert these columns still hold the old row.
  const isSame = sql`${budget.amountCents} = ${amountCents} AND ${budget.currency} = ${currency}`;
  const [row] = await db
    .insert(budget)
    .values({ userId, categoryId: owned.id, amountCents, currency })
    .onConflictDoUpdate({
      target: [budget.userId, budget.categoryId],
      set: {
        amountCents,
        currency,
        notified80For: sql`CASE WHEN ${isSame} THEN ${budget.notified80For} END`,
        notified100For: sql`CASE WHEN ${isSame} THEN ${budget.notified100For} END`,
      },
    })
    .returning();
  return {
    id: row!.id,
    categoryId: row!.categoryId,
    currency: row!.currency,
    limit: fromCents(row!.amountCents),
  };
}
