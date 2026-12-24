import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { fromCents } from '../../shared/money';
import { requireSettings } from '../settings/get-settings';
import { expectedIncome } from './expected-income.schema';
import type { IncomeFrequency } from './income-frequency';
import { nextIncomeDate } from './next-income-date';

/** Internal expected-income view kept in integer cents for domain use cases. */
export type ExpectedIncomeCentsView = {
  id: string;
  name: string;
  currency: string;
  frequency: IncomeFrequency;
  /** When the next one arrives. */
  nextOn: string;
  /** The original date recurrence is counted from, before clamping or rolling forward. */
  anchorOn: string;
  amountCents: number;
};

/** What an expected income looks like to the web and to an agent. */
export type ExpectedIncomeView = Omit<ExpectedIncomeCentsView, 'amountCents'> & {
  amount: number;
};

/** Internal query returning expected incomes in integer cents without decimal round-trips. */
export async function listExpectedIncomesCents(
  db: Db,
  userId: string,
  today?: string,
): Promise<ExpectedIncomeCentsView[]> {
  const day = today ?? todayIn((await requireSettings(db, userId)).timezone);
  const rows = await db
    .select()
    .from(expectedIncome)
    .where(and(eq(expectedIncome.userId, userId), eq(expectedIncome.active, true)))
    .orderBy(asc(expectedIncome.nextOn));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    currency: row.currency,
    frequency: row.frequency,
    nextOn: nextIncomeDate(row.frequency, row.nextOn, day),
    anchorOn: row.nextOn,
    amountCents: row.amountCents,
  }));
}

/** The incomes the user expects, with the day each one next arrives. */
export async function listExpectedIncomes(db: Db, userId: string, today?: string): Promise<ExpectedIncomeView[]> {
  const rows = await listExpectedIncomesCents(db, userId, today);
  return rows.map(({ amountCents, ...row }) => ({ ...row, amount: fromCents(amountCents) }));
}
