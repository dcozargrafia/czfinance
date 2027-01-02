import { and, eq, gte, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { startOfDayIn } from '../../shared/day-range.ts';
import { fromCents } from '../../shared/money';
import { card } from '../accounts/account.schema';
import { cardProduct, movementAmount, movementCurrency } from './card-currency';
import { isSpending } from './counted-movement';
import { monthOf, monthsBetween, shareInMonth } from './installments.ts';
import { transaction } from './transaction.schema';

/** One amount of the spending page: what a calendar month spent in a currency. */
export type SpentMonth = { month: string; currency: string };

/**
 * The expenses and refunds that may weigh on a month and the `earlierMonths` before it, on the user's clock: the
 * ones of those months, plus every spread one that may still owe any of them a share. Installments are
 * capped at 24 months, so two years before the earliest month. `shareInMonth` has the last word.
 */
export function mayWeighOnMonths(userId: string, timeZone: string, month: string, earlierMonths = 0) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  const firstDay = (monthIndex: number, yearOffset = 0) =>
    startOfDayIn(timeZone, new Date(Date.UTC(year + yearOffset, monthIndex, 1)).toISOString().slice(0, 10));
  const earliestMonth = monthNumber - 1 - earlierMonths;

  return and(
    eq(transaction.userId, userId),
    isSpending,
    lt(transaction.occurredAt, firstDay(monthNumber)),
    // Its own condition, not part of the `or`: SQLite only bounds the index range by an AND term,
    // and without it the query reads the user's whole history.
    gte(transaction.occurredAt, firstDay(earliestMonth, -2)),
    or(isNotNull(transaction.installmentMonths), gte(transaction.occurredAt, firstDay(earliestMonth))),
  );
}

/** What a movement costs in a calendar month, in cents of its own currency (the card's for a foreign charge). */
const shareOf = (
  row: { amountCents: number; installmentMonths: number | null; occurredAt: Date },
  timeZone: string,
  month: string,
) => shareInMonth(row.amountCents, row.installmentMonths, monthsBetween(monthOf(row.occurredAt, timeZone), month));

/**
 * The WHERE of the movements that make up what a month spent in a currency. The spread ones are read
 * first and picked by `shareInMonth`, the rule the spending page adds up with, so both agree on which
 * count. Their ids travel as one JSON parameter: D1 allows 100 per statement.
 * The query must left-join `card` and `cardProduct`, as `card-currency.ts` says.
 */
export async function spentMonthFilter(db: Db, userId: string, timeZone: string, { month, currency }: SpentMonth) {
  const mayWeigh = mayWeighOnMonths(userId, timeZone, month);
  const isInCurrency = eq(movementCurrency, currency);
  const spread = await db
    .select({
      id: transaction.id,
      amountCents: movementAmount,
      installmentMonths: transaction.installmentMonths,
      occurredAt: transaction.occurredAt,
    })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
    .where(and(mayWeigh, isNotNull(transaction.installmentMonths), isInCurrency));
  const ids = spread.filter((row) => shareOf(row, timeZone, month) > 0).map((row) => row.id);

  return and(
    mayWeigh,
    isInCurrency,
    or(
      isNull(transaction.installmentMonths),
      sql`${transaction.id} in (select value from json_each(${JSON.stringify(ids)}))`,
    ),
  );
}

/** A listed movement's part of the month, and which of its months it is, counting from 1. */
export function monthShareOf(row: typeof transaction.$inferSelect, timeZone: string, month: string) {
  const amountCents = row.primaryAmountCents ?? row.amountCents;
  return {
    amount: fromCents(shareOf({ ...row, amountCents }, timeZone, month)),
    installment: monthsBetween(monthOf(row.occurredAt, timeZone), month) + 1,
  };
}
