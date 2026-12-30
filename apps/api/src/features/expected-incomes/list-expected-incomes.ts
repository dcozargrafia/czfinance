import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { fromCents } from '../../shared/money';
import { requireSettings } from '../settings/get-settings';
import type { IncomeFrequency } from './income-frequency';
import { canReopen, firstOpenDate, undoableSkip } from './income-schedule.ts';
import { expectedIncomeQueries, toExpectedIncomes, type ExpectedIncomeRow } from './settle-expected-income';

/** What an expected income looks like to the web and to an agent. */
export type ExpectedIncomeView = {
  id: string;
  name: string;
  amount: number;
  currency: string;
  frequency: IncomeFrequency;
  /** The first date that waits: before today it is late. Null when an irregular income is answered. */
  nextOn: string | null;
  /** The original date recurrence is counted from. */
  anchorOn: string;
  /** The last date skipped, while the skip can be taken back. */
  undoableSkip: string | null;
  /** The income that arrived for the last date answered, while that can be taken back. */
  lastArrival: { transactionId: string; dueOn: string; day: string; amount: number } | null;
};

/** The incomes the user expects with their dates, in integer cents, for domain use cases. One query for D1. */
export async function listExpectedIncomesCents(db: Db, userId: string): Promise<ExpectedIncomeRow[]> {
  return toExpectedIncomes(...(await db.batch(expectedIncomeQueries(db, userId))));
}

/** The incomes the user expects, the first to wait first. */
export async function listExpectedIncomes(db: Db, userId: string): Promise<ExpectedIncomeView[]> {
  const [{ timezone }, incomes] = await Promise.all([
    requireSettings(db, userId),
    listExpectedIncomesCents(db, userId),
  ]);
  return incomes
    .map((income) => {
      const [last] = income.arrivals;
      return {
        id: income.id,
        name: income.name,
        amount: fromCents(income.amountCents),
        currency: income.currency,
        frequency: income.frequency,
        nextOn: firstOpenDate(income),
        anchorOn: income.anchorOn,
        undoableSkip: undoableSkip(income),
        lastArrival:
          last && canReopen(income, last.dueOn)
            ? {
                transactionId: last.transactionId,
                dueOn: last.dueOn,
                day: todayIn(timezone, last.occurredAt),
                amount: fromCents(last.amountCents),
              }
            : null,
      };
    })
    .sort((a, b) => (a.nextOn ?? '9999').localeCompare(b.nextOn ?? '9999'));
}
