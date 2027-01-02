import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { categoryName } from '../categories/category-display';
import { category } from '../categories/category.schema';
import { requireSettings } from '../settings/get-settings';
import { isSpending } from '../transactions/counted-movement';
import { monthOf } from '../transactions/installments';
import { transaction } from '../transactions/transaction.schema';
import { categoryExpenses, monthExpenseRows } from './get-category-spending';
import { completeMonths, spendingHistory, type HistoryFigures } from './spending-history';

export const getSpendingHistoryInput = z.object({
  months: z
    .number()
    .int()
    .min(1)
    .max(12)
    .optional()
    .describe('How many complete months before the current one to compare with. Defaults to 3'),
});

/** The user's first expense or refund, whatever its age: the months before it are not months of zero spending. */
const firstExpense = (db: Db, userId: string) =>
  db
    .select({ occurredAt: transaction.occurredAt })
    .from(transaction)
    .where(and(eq(transaction.userId, userId), isSpending))
    .orderBy(asc(transaction.occurredAt))
    .limit(1);

const figures = (row: HistoryFigures) => ({
  amount: fromCents(row.amountCents),
  average: row.averageCents === null ? null : fromCents(row.averageCents),
  earlierAmounts: row.earlierCents.map(fromCents),
});

/**
 * Each category's current month so far beside its usual one: the average of the complete months
 * before it, and those months one by one. One D1 batch reads the whole period.
 */
export async function getSpendingHistory(
  db: Db,
  userId: string,
  locale: Locale,
  { months = 3 }: z.infer<typeof getSpendingHistoryInput>,
) {
  const { timezone, primaryCurrency } = await requireSettings(db, userId);
  const month = todayIn(timezone).slice(0, 7);
  const [rows, [first], categories] = await db.batch([
    monthExpenseRows(db, userId, timezone, month, months),
    firstExpense(db, userId),
    db
      .select({
        id: category.id,
        name: category.name,
        systemKey: category.systemKey,
        icon: category.icon,
        color: category.color,
      })
      .from(category)
      .where(eq(category.userId, userId)),
  ]);
  const firstExpenseMonth = first ? monthOf(first.occurredAt, timezone) : null;
  const blocks = spendingHistory(categoryExpenses(rows, timezone), {
    month,
    months,
    firstExpenseMonth,
    primaryCurrency,
  });
  const byId = new Map(categories.map((row) => [row.id, row]));

  return {
    month,
    earlierMonths: completeMonths(month, months, firstExpenseMonth),
    currencies: blocks.map((block) => ({
      currency: block.currency,
      total: figures(block.total),
      categories: block.categories.map((row) => {
        const info = byId.get(row.categoryId);
        return {
          categoryId: row.categoryId,
          name: info ? categoryName(info, locale) : '',
          icon: info?.icon ?? null,
          color: info?.color ?? null,
          ...figures(row),
        };
      }),
    })),
  };
}
