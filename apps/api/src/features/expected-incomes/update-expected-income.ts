import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate } from '../../shared/dates';
import { AppError, found } from '../../shared/errors';
import { toCents } from '../../shared/money';
import { createExpectedIncomeInput } from './create-expected-income';
import { expectedIncome } from './expected-income.schema';
import { firstOpenDate, lastAnsweredOn } from './income-schedule.ts';
import { listExpectedIncomesCents } from './list-expected-incomes';

export const updateExpectedIncomeToolInput = createExpectedIncomeInput
  .omit({ currency: true })
  .partial()
  .extend({
    id: z.string().min(1),
    nextOn: isoDate.optional().describe('When the next one arrives (YYYY-MM-DD); the later ones count from it'),
  });

export const updateExpectedIncomeInput = updateExpectedIncomeToolInput.omit({ id: true });

/**
 * Corrects an income the user expects. Only what is still to come changes: the incomes that arrived keep
 * their link. A date already answered is refused, or it would be asked about twice; one that passed since
 * waits as a late one.
 */
export async function updateExpectedIncome(
  db: Db,
  userId: string,
  id: string,
  patch: z.infer<typeof updateExpectedIncomeInput>,
) {
  const income = found(
    (await listExpectedIncomesCents(db, userId)).find((item) => item.id === id),
    'expected_income_not_found',
  );
  const shownOn = firstOpenDate(income);
  const nextOn = patch.nextOn ?? shownOn ?? income.anchorOn;
  const frequency = patch.frequency ?? income.frequency;
  // The stored date is the anchor: Feb 28 may stand for the 31st, so it stays unless the dates change.
  const moves = (patch.nextOn !== undefined && nextOn !== shownOn) || frequency !== income.frequency;
  const lastAnswered = lastAnsweredOn(income);
  if (moves && lastAnswered && nextOn <= lastAnswered) throw new AppError('recurring_date_settled', 409);
  const fields: Partial<typeof expectedIncome.$inferInsert> = {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.amount === undefined ? {} : { amountCents: toCents(patch.amount) }),
    ...(moves ? { frequency, nextOn } : {}),
  };
  if (Object.keys(fields).length > 0)
    await db
      .update(expectedIncome)
      .set(fields)
      .where(and(eq(expectedIncome.id, id), eq(expectedIncome.userId, userId)));
  const edited = moves ? { ...income, frequency, anchorOn: nextOn } : income;
  return { id, nextOn: firstOpenDate(edited) };
}
