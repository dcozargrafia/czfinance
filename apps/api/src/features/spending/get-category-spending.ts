import { and, eq, gte, inArray, isNotNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { startOfDayIn } from '../../shared/day-range.ts';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { card } from '../accounts/account.schema';
import { categoryName } from '../categories/category-display';
import { category } from '../categories/category.schema';
import { requireSettings } from '../settings/get-settings';
import { cardProduct, movementAmount, movementCurrency } from '../transactions/card-currency';
import { monthOf } from '../transactions/installments';
import { transaction } from '../transactions/transaction.schema';
import { categorySpending, previousMonthOf, type CategoryExpense } from './category-spending';

export const getCategorySpendingInput = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional()
    .describe("Calendar month, YYYY-MM, on the user's clock. The current month when omitted"),
});

/**
 * The expenses that weigh on a month and the `earlierMonths` before it, on the user's clock, plus
 * every spread expense that may still owe any of them a share. Installments are capped at 24 months,
 * so two years before the earliest month. The query is returned unawaited, so a caller can batch it.
 */
export function monthExpenseRows(db: Db, userId: string, timeZone: string, month: string, earlierMonths = 1) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const firstDay = (monthIndex: number, yearOffset = 0) =>
    startOfDayIn(timeZone, new Date(Date.UTC(year + yearOffset, monthIndex, 1)).toISOString().slice(0, 10));
  const earliestMonth = monthNumber - 1 - earlierMonths;

  return db
    .select({
      categoryId: transaction.categoryId,
      currency: movementCurrency,
      amountCents: movementAmount,
      installmentMonths: transaction.installmentMonths,
      occurredAt: transaction.occurredAt,
    })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, 'expense'),
        eq(transaction.excluded, false),
        lt(transaction.occurredAt, firstDay(monthNumber)),
        // Its own condition, not part of the `or`: SQLite only bounds the index range by an AND term,
        // and without it the query reads the user's whole history.
        gte(transaction.occurredAt, firstDay(earliestMonth, -2)),
        or(isNotNull(transaction.installmentMonths), gte(transaction.occurredAt, firstDay(earliestMonth))),
      ),
    );
}

/** The rows of `monthExpenseRows` as the pure rule reads them. */
export const categoryExpenses = (
  rows: Awaited<ReturnType<typeof monthExpenseRows>>,
  timeZone: string,
): CategoryExpense[] =>
  rows.map((row) => ({ ...row, amountCents: Number(row.amountCents), month: monthOf(row.occurredAt, timeZone) }));

/**
 * What the expenses of a calendar month went to, per currency and category, with the month before
 * beside each figure. Every account counts, savings ones included: an expense paid from savings is
 * still money spent. Transfers and balance adjustments are never expenses (D3).
 */
export async function getCategorySpending(
  db: Db,
  userId: string,
  locale: Locale,
  input: z.infer<typeof getCategorySpendingInput>,
) {
  const settings = await requireSettings(db, userId);
  const month = input.month ?? todayIn(settings.timezone).slice(0, 7);
  const rows = await monthExpenseRows(db, userId, settings.timezone, month);
  const blocks = categorySpending(categoryExpenses(rows, settings.timezone), month, settings.primaryCurrency);
  const ids = [...new Set(blocks.flatMap((block) => block.categories.map((row) => row.categoryId)))];
  const categories =
    ids.length === 0
      ? []
      : await db
          .select({
            id: category.id,
            name: category.name,
            systemKey: category.systemKey,
            icon: category.icon,
            color: category.color,
          })
          .from(category)
          .where(and(eq(category.userId, userId), inArray(category.id, ids)));
  const byId = new Map(categories.map((row) => [row.id, row]));

  return {
    month,
    previousMonth: previousMonthOf(month),
    currencies: blocks.map((block) => ({
      currency: block.currency,
      total: fromCents(block.totalCents),
      previousTotal: fromCents(block.previousTotalCents),
      categories: block.categories.map((row) => {
        const info = byId.get(row.categoryId);
        return {
          categoryId: row.categoryId,
          name: info ? categoryName(info, locale) : '',
          icon: info?.icon ?? null,
          color: info?.color ?? null,
          amount: fromCents(row.amountCents),
          previousAmount: fromCents(row.previousAmountCents),
        };
      }),
    })),
  };
}
