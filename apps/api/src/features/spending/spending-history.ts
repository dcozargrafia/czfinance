/**
 * What is normal in each category: the current month so far beside the average of the complete
 * months before it. Money never mixes currencies (D5), and a spread expense weighs only the share
 * of each month.
 */

import { monthsBetween, shareInMonth } from '../transactions/installments.ts';
import { byPrimaryCurrency, previousMonthOf, type CategoryExpense } from './category-spending.ts';

export type HistoryFigures = {
  /** The current month so far. */
  amountCents: number;
  /** The usual month, or null when the user has no complete month yet. */
  averageCents: number | null;
  /** Each complete month, in the order of `completeMonths`. */
  earlierCents: number[];
};

export type CurrencyHistory = {
  currency: string;
  total: HistoryFigures;
  /** Every category that spent in the period, this month's largest first. */
  categories: (HistoryFigures & { categoryId: string })[];
};

/**
 * Up to `months` complete months before the current one, newest first. The months before the user's
 * first expense are left out: they are missing data, not months that spent nothing.
 */
export function completeMonths(month: string, months: number, firstExpenseMonth: string | null): string[] {
  if (firstExpenseMonth === null) return [];
  const count = Math.max(0, Math.min(months, monthsBetween(firstExpenseMonth, month)));
  const earlier: string[] = [];
  for (let at = previousMonthOf(month); earlier.length < count; at = previousMonthOf(at)) earlier.push(at);
  return earlier;
}

/** The usual month over the complete ones, in whole cents. A month that spent nothing counts as zero. */
export const averageCents = (monthlyCents: number[]): number | null =>
  monthlyCents.length === 0
    ? null
    : Math.round(monthlyCents.reduce((sum, cents) => sum + cents, 0) / monthlyCents.length);

const figuresOf = ([amountCents = 0, ...earlierCents]: number[]): HistoryFigures => ({
  amountCents,
  averageCents: averageCents(earlierCents),
  earlierCents,
});

/** The history per currency, the primary currency first and the rest alphabetically. */
export function spendingHistory(
  expenses: CategoryExpense[],
  period: { month: string; months: number; firstExpenseMonth: string | null; primaryCurrency: string },
): CurrencyHistory[] {
  const columns = [period.month, ...completeMonths(period.month, period.months, period.firstExpenseMonth)];
  const byCurrency = new Map<string, Map<string, number[]>>();

  for (const expense of expenses) {
    const shares = columns.map((month) =>
      shareInMonth(expense.amountCents, expense.installmentMonths, monthsBetween(expense.month, month)),
    );
    if (shares.every((share) => share === 0)) continue;

    const categories = byCurrency.get(expense.currency) ?? new Map<string, number[]>();
    byCurrency.set(expense.currency, categories);
    const sums = categories.get(expense.categoryId);
    categories.set(expense.categoryId, sums ? sums.map((sum, index) => sum + shares[index]!) : shares);
  }

  return [...byCurrency]
    .map(([currency, categories]) => {
      const rows = [...categories.values()];
      return {
        currency,
        total: figuresOf(columns.map((_, index) => rows.reduce((sum, row) => sum + row[index]!, 0))),
        categories: [...categories]
          .map(([categoryId, sums]) => ({ categoryId, ...figuresOf(sums) }))
          .sort((a, b) => b.amountCents - a.amountCents || (b.averageCents ?? 0) - (a.averageCents ?? 0)),
      };
    })
    .sort(byPrimaryCurrency(period.primaryCurrency));
}
