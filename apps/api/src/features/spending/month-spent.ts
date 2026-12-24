import { monthOf, monthsBetween, shareInMonth } from '../transactions/installments.ts';

export type MonthExpense = { amountCents: number; months: number | null; occurredAt: Date };

/** What the expenses cost in a calendar month, each spread one only the share that month carries. */
export const monthSpentCents = (expenses: MonthExpense[], timeZone: string, month: string): number =>
  expenses.reduce(
    (sum, item) =>
      sum + shareInMonth(item.amountCents, item.months, monthsBetween(monthOf(item.occurredAt, timeZone), month)),
    0,
  );
