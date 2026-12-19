import { and, asc, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { fromCents } from '../../shared/money';
import { counterparty } from '../counterparties/counterparty.schema';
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
  /** Who pays it, when the user said so. */
  counterparty: { id: string; name: string } | null;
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
    .select({ income: expectedIncome, counterpartyName: counterparty.name })
    .from(expectedIncome)
    // The join hangs off an id taken from the user's own income row, and the contact has to be
    // theirs too, so no other user's contact can be pulled in.
    .leftJoin(counterparty, and(eq(counterparty.id, expectedIncome.counterpartyId), eq(counterparty.userId, userId)))
    .where(and(eq(expectedIncome.userId, userId), eq(expectedIncome.active, true)))
    .orderBy(asc(expectedIncome.nextOn));
  return rows.map(({ income: row, counterpartyName }) => ({
    id: row.id,
    name: row.name,
    currency: row.currency,
    frequency: row.frequency,
    nextOn: nextIncomeDate(row.frequency, row.nextOn, day),
    anchorOn: row.nextOn,
    amountCents: row.amountCents,
    counterparty: row.counterpartyId ? { id: row.counterpartyId, name: counterpartyName ?? '' } : null,
  }));
}

/** The incomes the user expects, with the day each one next arrives. */
export async function listExpectedIncomes(db: Db, userId: string, today?: string): Promise<ExpectedIncomeView[]> {
  const rows = await listExpectedIncomesCents(db, userId, today);
  return rows.map(({ amountCents, ...row }) => ({ ...row, amount: fromCents(amountCents) }));
}
