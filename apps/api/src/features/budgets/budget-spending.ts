import { and, eq, gte, inArray, isNotNull, isNull, lt, sum } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { startOfDayIn } from '../../shared/day-range.ts';
import { card } from '../accounts/account.schema';
import { cardProduct, movementCurrency } from '../transactions/card-currency';
import { countedAmount, isSpending } from '../transactions/counted-movement';
import { monthOf, monthsBetween, shareInMonth } from '../transactions/installments';
import { transaction } from '../transactions/transaction.schema';
import { budget } from './budget.schema';

/** The key a budget's spending is stored under: its category and its currency. */
export const spendingKey = (row: { categoryId: string; currency: string }) => `${row.categoryId}|${row.currency}`;

/**
 * What each budget of the user has spent in the current month on the user's clock, keyed by
 * `spendingKey`. `categoryIds` narrows it to the budgets of those categories. The month is returned
 * too (YYYY-MM), so a caller names the same month the totals belong to.
 */
export async function spentThisMonth(db: Db, userId: string, timezone: string, categoryIds?: string[]) {
  const today = todayIn(timezone);
  const currentMonth = today.slice(0, 7);
  const monthStart = `${today.slice(0, 8)}01`;
  // The month ends where the next one starts, on the user's clock: a movement dated next month
  // belongs to that month's budget, never this one.
  const [year, month] = monthStart.split('-').map(Number) as [number, number];
  const nextMonthStart = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  // Installments are capped at 24 months; keep a full extra month at the lower edge.
  const lookbackStart = new Date(Date.UTC(year - 2, month - 1, 1)).toISOString().slice(0, 10);
  // The expenses of the month itself, plus every spread expense that still owes this month a share:
  // a purchase of 600,000 over six months weighs 100,000 on each of those months. A foreign card
  // charge counts its value in the card's currency, the same one its debt sits in. A refund takes away.
  const matchingBudget = and(
    eq(budget.userId, userId),
    eq(budget.categoryId, transaction.categoryId),
    eq(budget.currency, movementCurrency),
    categoryIds ? inArray(budget.categoryId, categoryIds) : undefined,
  );
  const expenseBeforeMonthEnd = and(
    eq(transaction.userId, userId),
    isSpending,
    lt(transaction.occurredAt, startOfDayIn(timezone, nextMonthStart)),
  );
  const [ordinary, installments] = await Promise.all([
    db
      .select({ categoryId: budget.categoryId, currency: budget.currency, cents: sum(countedAmount) })
      .from(transaction)
      .leftJoin(card, eq(card.id, transaction.cardId))
      .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
      .innerJoin(budget, matchingBudget)
      .where(
        and(
          expenseBeforeMonthEnd,
          isNull(transaction.installmentMonths),
          gte(transaction.occurredAt, startOfDayIn(timezone, monthStart)),
        ),
      )
      .groupBy(budget.categoryId, budget.currency),
    db
      .select({
        categoryId: budget.categoryId,
        currency: budget.currency,
        amountCents: countedAmount,
        months: transaction.installmentMonths,
        occurredAt: transaction.occurredAt,
      })
      .from(transaction)
      .leftJoin(card, eq(card.id, transaction.cardId))
      .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
      .innerJoin(budget, matchingBudget)
      .where(
        and(
          expenseBeforeMonthEnd,
          isNotNull(transaction.installmentMonths),
          gte(transaction.occurredAt, startOfDayIn(timezone, lookbackStart)),
        ),
      ),
  ]);
  const totals = new Map(ordinary.map((row) => [spendingKey(row), Number(row.cents ?? 0)]));
  for (const item of installments) {
    const key = spendingKey(item);
    const elapsed = monthsBetween(monthOf(item.occurredAt, timezone), currentMonth);
    totals.set(key, (totals.get(key) ?? 0) + shareInMonth(item.amountCents, item.months, elapsed));
  }
  return { month: currentMonth, totals };
}
