/**
 * What the expenses of a calendar month went to: per currency and category, with the month before
 * beside each figure. Money never mixes currencies (D5), and a spread expense weighs only the share
 * of each month, the way the budgets read it.
 */

import { monthsBetween, shareInMonth } from '../transactions/installments.ts';

/** One expense as the breakdown reads it, or a refund, whose amount is negative; `month` is its calendar month on the user's clock. */
export type CategoryExpense = {
  categoryId: string;
  currency: string;
  amountCents: number;
  installmentMonths: number | null;
  month: string;
};

export type CategorySpendingRow = { categoryId: string; amountCents: number; previousAmountCents: number };

export type CurrencySpending = {
  currency: string;
  totalCents: number;
  previousTotalCents: number;
  /** The categories that spent in the month, largest first. */
  categories: CategorySpendingRow[];
};

/** The calendar month before another, YYYY-MM. */
export const previousMonthOf = (month: string): string => {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, monthNumber - 2, 1)).toISOString().slice(0, 7);
};

/** Sorts currency blocks: the primary currency first and the rest alphabetically. */
export const byPrimaryCurrency =
  (primaryCurrency: string) =>
  (a: { currency: string }, b: { currency: string }): number =>
    a.currency === primaryCurrency ? -1 : b.currency === primaryCurrency ? 1 : a.currency.localeCompare(b.currency);

/**
 * The month's spending per currency, the primary currency first and the rest alphabetically. A
 * currency or a category that spent nothing in the month is left out, even when it spent the month
 * before: the page answers where this month's money went. One that got back more than it spent stays, below zero.
 */
export function categorySpending(
  expenses: CategoryExpense[],
  month: string,
  primaryCurrency: string,
): CurrencySpending[] {
  const previousMonth = previousMonthOf(month);
  const byCurrency = new Map<string, Map<string, CategorySpendingRow>>();

  for (const expense of expenses) {
    const amountCents = shareInMonth(
      expense.amountCents,
      expense.installmentMonths,
      monthsBetween(expense.month, month),
    );
    const previousAmountCents = shareInMonth(
      expense.amountCents,
      expense.installmentMonths,
      monthsBetween(expense.month, previousMonth),
    );
    if (amountCents === 0 && previousAmountCents === 0) continue;

    const categories = byCurrency.get(expense.currency) ?? new Map<string, CategorySpendingRow>();
    byCurrency.set(expense.currency, categories);
    const row = categories.get(expense.categoryId) ?? {
      categoryId: expense.categoryId,
      amountCents: 0,
      previousAmountCents: 0,
    };
    categories.set(expense.categoryId, row);
    row.amountCents += amountCents;
    row.previousAmountCents += previousAmountCents;
  }

  return [...byCurrency]
    .map(([currency, categories]) => {
      const rows = [...categories.values()];
      return {
        currency,
        totalCents: rows.reduce((sum, row) => sum + row.amountCents, 0),
        previousTotalCents: rows.reduce((sum, row) => sum + row.previousAmountCents, 0),
        categories: rows.filter((row) => row.amountCents !== 0).sort((a, b) => b.amountCents - a.amountCents),
      };
    })
    .filter((block) => block.categories.length > 0)
    .sort(byPrimaryCurrency(primaryCurrency));
}
