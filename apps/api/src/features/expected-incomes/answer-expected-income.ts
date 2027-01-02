import { and, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, todayIn } from '../../shared/dates';
import { startOfDayIn } from '../../shared/day-range';
import { AppError, found } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import { requireSettings } from '../settings/get-settings';
import { countedType } from '../transactions/counted-movement';
import { transaction } from '../transactions/transaction.schema';
import { expectedIncome } from './expected-income.schema';
import { canReopen, firstOpenDate, openDatesIn, undoableSkip } from './income-schedule.ts';
import { addDays } from './next-income-date.ts';
import {
  expectedIncomeQueries,
  linkArrival,
  toExpectedIncomes,
  toSettledIncome,
  type SettledIncome,
} from './settle-expected-income';

/** What the user says about a date an income was expected on (#247): it arrived, it is not coming, or neither after all. */

const dueOn = isoDate.optional().describe('Which expected date; defaults to the first one that waits');

export const arriveExpectedIncomeInput = z.object({
  dueOn,
  transactionId: z.string().min(1).describe('The income already recorded that is this one'),
});
export const skipExpectedIncomeInput = z.object({ dueOn });
export const reopenExpectedIncomeInput = z.object({
  dueOn: isoDate.describe('The date to ask about again: `undoableSkip` or `lastArrival.dueOn` in the list'),
});

const withId = { id: z.string().min(1) };
export const arriveExpectedIncomeToolInput = arriveExpectedIncomeInput.extend(withId);
export const skipExpectedIncomeToolInput = skipExpectedIncomeInput.extend(withId);
export const reopenExpectedIncomeToolInput = reopenExpectedIncomeInput.extend(withId);

async function loadExpectedIncome(db: Db, userId: string, id: string) {
  const incomes = toExpectedIncomes(...(await db.batch(expectedIncomeQueries(db, userId))));
  return found(
    incomes.find((income) => income.id === id),
    'expected_income_not_found',
  );
}

/** One expected income and one of its dates that waits: the one asked for, or the first. */
export async function loadOpenDate(db: Db, userId: string, id: string, asked: string | undefined) {
  const income = await loadExpectedIncome(db, userId, id);
  const day = asked ?? firstOpenDate(income);
  if (!day || openDatesIn(income, day, day).length === 0) throw new AppError('expected_income_settled', 409);
  return { income, dueOn: day };
}

/** Says that an income already recorded is the one expected: nothing new is written, only the link. */
export async function arriveExpectedIncome(
  db: Db,
  userId: string,
  id: string,
  input: z.infer<typeof arriveExpectedIncomeInput>,
): Promise<SettledIncome> {
  const match = await loadOpenDate(db, userId, id, input.dueOn);
  const movement = found(
    await db
      .select({ type: transaction.type, refund: transaction.refund, transferId: transaction.transferId })
      .from(transaction)
      .where(and(eq(transaction.id, input.transactionId), eq(transaction.userId, userId)))
      .get(),
    'transaction_not_found',
  );
  if (countedType(movement) !== 'income' || movement.transferId) throw new AppError('invalid_input');
  const linked = await linkArrival(db, userId, input.transactionId, match);
  // The date or the income was taken by another device, or this income already is the arrival of another date.
  if (linked.length === 0) throw new AppError('expected_income_settled', 409);
  return toSettledIncome(match);
}

/** Says that the income of a date is not coming. Only the first that waits: the mark covers every date before it. */
export async function skipExpectedIncome(
  db: Db,
  userId: string,
  id: string,
  input: z.infer<typeof skipExpectedIncomeInput>,
) {
  const { income, dueOn: day } = await loadOpenDate(db, userId, id, input.dueOn);
  if (day !== firstOpenDate(income)) throw new AppError('expected_income_settled', 409);
  const skipped = await db
    .update(expectedIncome)
    .set({ settledOn: day })
    .where(sameDates(userId, income))
    .returning({ id: expectedIncome.id });
  if (skipped.length === 0) throw new AppError('expected_income_settled', 409);
  return { id, skippedOn: day, nextOn: firstOpenDate({ ...income, settledOn: day }) };
}

/**
 * Asks about a date again: takes back a skip, or says that the income linked to it was not that one. The
 * income stays in the ledger, on its own.
 */
export async function reopenExpectedIncome(
  db: Db,
  userId: string,
  id: string,
  input: z.infer<typeof reopenExpectedIncomeInput>,
) {
  const income = await loadExpectedIncome(db, userId, id);
  const arrival = income.arrivals.find((movement) => movement.dueOn === input.dueOn);
  if (arrival && canReopen(income, input.dueOn)) {
    await db
      .update(transaction)
      .set({ expectedIncomeId: null, paidDueOn: null })
      .where(
        and(
          eq(transaction.id, arrival.transactionId),
          eq(transaction.userId, userId),
          eq(transaction.expectedIncomeId, id),
          eq(transaction.paidDueOn, input.dueOn),
        ),
      );
    const arrivedOn = income.arrivedOn.filter((day) => day !== input.dueOn);
    return { id, nextOn: firstOpenDate({ ...income, arrivedOn }) };
  }
  const reopened =
    undoableSkip(income) === input.dueOn
      ? await db
          .update(expectedIncome)
          .set({ settledOn: addDays(input.dueOn, -1) })
          .where(sameDates(userId, income))
          .returning({ id: expectedIncome.id })
      : [];
  if (reopened.length === 0) throw new AppError('expected_income_not_undoable', 409);
  return { id, nextOn: input.dueOn };
}

/** The guard of a write worked out from dates read before: another device may have answered or edited them since. */
const sameDates = (userId: string, income: Awaited<ReturnType<typeof loadExpectedIncome>>) =>
  and(
    eq(expectedIncome.id, income.id),
    eq(expectedIncome.userId, userId),
    eq(expectedIncome.nextOn, income.anchorOn),
    eq(expectedIncome.frequency, income.frequency),
    sql`${expectedIncome.settledOn} is ${income.settledOn}`,
  );

/** How far from the expected date a recorded income is offered: the user picks, so it is wide. */
const CANDIDATE_DAYS = 20;
const MAX_CANDIDATES = 5;

/** The incomes already recorded that may be the one of a date, the likeliest first. */
export async function listArrivalCandidates(db: Db, userId: string, id: string, asked: string | undefined) {
  const { income, dueOn: day } = await loadOpenDate(db, userId, id, asked);
  const { timezone } = await requireSettings(db, userId);
  const rows = await db
    .select({
      id: transaction.id,
      title: transaction.title,
      amountCents: transaction.amountCents,
      currency: transaction.currency,
      occurredAt: transaction.occurredAt,
    })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, 'income'),
        eq(transaction.refund, false),
        eq(transaction.currency, income.currency),
        eq(transaction.excluded, false),
        isNull(transaction.cardId),
        isNull(transaction.transferId),
        isNull(transaction.expectedIncomeId),
        gte(transaction.occurredAt, startOfDayIn(timezone, addDays(day, -CANDIDATE_DAYS))),
        lt(transaction.occurredAt, startOfDayIn(timezone, addDays(day, CANDIDATE_DAYS + 1))),
      ),
    )
    .orderBy(sql`abs(${transaction.amountCents} - ${income.amountCents})`, desc(transaction.occurredAt))
    .limit(MAX_CANDIDATES);
  return rows.map(({ amountCents, occurredAt, ...row }) => ({
    ...row,
    amount: fromCents(amountCents),
    day: todayIn(timezone, occurredAt),
  }));
}
