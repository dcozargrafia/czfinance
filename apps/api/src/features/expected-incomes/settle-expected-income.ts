import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { failedWith } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import { transaction } from '../transactions/transaction.schema';
import { expectedIncome } from './expected-income.schema';
import type { IncomeMatch } from './income-match.ts';
import { firstOpenDate, type IncomeSchedule } from './income-schedule.ts';

/** An expected income with its dates, in integer cents. */
export type ExpectedIncomeRow = IncomeSchedule & {
  id: string;
  name: string;
  currency: string;
  amountCents: number;
  arrivals: { transactionId: string; dueOn: string; amountCents: number; occurredAt: Date }[];
};

/** The active expected incomes of a user and the movements they became, for `toExpectedIncomes`: two statements for one batch. */
export const expectedIncomeQueries = (db: Db, userId: string) =>
  [
    db
      .select()
      .from(expectedIncome)
      .where(and(eq(expectedIncome.userId, userId), eq(expectedIncome.active, true))),
    db
      .select({
        transactionId: transaction.id,
        expectedIncomeId: transaction.expectedIncomeId,
        dueOn: transaction.paidDueOn,
        amountCents: transaction.amountCents,
        occurredAt: transaction.occurredAt,
      })
      .from(transaction)
      .where(
        and(
          eq(transaction.userId, userId),
          // An arrival edited into an expense, or marked as a refund, is one no more.
          eq(transaction.type, 'income'),
          eq(transaction.refund, false),
          isNotNull(transaction.expectedIncomeId),
          isNotNull(transaction.paidDueOn),
        ),
      ),
  ] as const;

type Reads = ReturnType<typeof expectedIncomeQueries>;

export function toExpectedIncomes(rows: Awaited<Reads[0]>, movements: Awaited<Reads[1]>): ExpectedIncomeRow[] {
  return rows.map(({ id, name, currency, amountCents, frequency, nextOn, settledOn }) => {
    const arrivals = movements
      .filter((movement) => movement.expectedIncomeId === id)
      .map(({ expectedIncomeId: _, dueOn, ...movement }) => ({ ...movement, dueOn: dueOn! }))
      .sort((a, b) => b.dueOn.localeCompare(a.dueOn));
    const arrivedOn = arrivals.map(({ dueOn }) => dueOn);
    return { id, name, currency, amountCents, frequency, anchorOn: nextOn, settledOn, arrivedOn, arrivals };
  });
}

/** The date still waits: nobody skipped it, no other income arrived for it, and its dates are the ones read. */
const stillOpen = (userId: string, { income, dueOn }: IncomeMatch) => sql`(
  exists (
    select 1 from ${expectedIncome}
    where ${expectedIncome.id} = ${income.id} and ${expectedIncome.userId} = ${userId} and ${expectedIncome.active} = 1
      and ${expectedIncome.nextOn} = ${income.anchorOn} and ${expectedIncome.frequency} = ${income.frequency}
      and coalesce(${expectedIncome.settledOn}, '') < ${dueOn}
  ) and not exists (
    select 1 from ${transaction} as arrived
    where arrived.user_id = ${userId} and arrived.expected_income_id = ${income.id}
      and arrived.paid_due_on = ${dueOn} and arrived.type = 'income' and not arrived.refund
  )
)`;

/**
 * Marks a movement as the arrival of a date, in the batch that records it. Two incomes at once cannot
 * take the same date: the guard is in the write, and the one that comes second stays an income without
 * a link. It answers a row only when it linked.
 */
export const linkArrival = (db: Db, userId: string, transactionId: string, match: IncomeMatch) =>
  db
    .update(transaction)
    .set({ expectedIncomeId: match.income.id, paidDueOn: match.dueOn })
    .where(
      and(
        eq(transaction.id, transactionId),
        eq(transaction.userId, userId),
        eq(transaction.type, 'income'),
        eq(transaction.refund, false),
        isNull(transaction.expectedIncomeId),
        stillOpen(userId, match),
      ),
    )
    .returning({ id: transaction.id });

/**
 * The same when the user said which date it is: if that date was answered meanwhile the whole batch
 * fails, instead of recording an income nobody asked for. The column refuses the null.
 */
export const linkArrivalOrFail = (db: Db, userId: string, transactionId: string, match: IncomeMatch) =>
  db
    .update(transaction)
    .set({
      expectedIncomeId: match.income.id,
      paidDueOn: match.dueOn,
      amountCents: sql`case when ${stillOpen(userId, match)} then ${transaction.amountCents} end`,
    })
    .where(and(eq(transaction.id, transactionId), eq(transaction.userId, userId)))
    .returning({ id: transaction.id });

export const isArrivalGuard = (error: unknown): boolean =>
  failedWith(error, /NOT NULL constraint failed: transaction\.amount_cents/);

/** The date an income just answered, to tell the user: which one, and when the next is. */
export type SettledIncome = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  dueOn: string;
  nextOn: string | null;
};

export const toSettledIncome = ({ income, dueOn }: IncomeMatch): SettledIncome => ({
  id: income.id,
  name: income.name,
  amount: fromCents(income.amountCents),
  currency: income.currency,
  dueOn,
  nextOn: firstOpenDate({ ...income, arrivedOn: [...income.arrivedOn, dueOn] }),
});
