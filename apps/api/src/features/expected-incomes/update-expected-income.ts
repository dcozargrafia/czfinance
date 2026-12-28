import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, todayIn } from '../../shared/dates';
import { found } from '../../shared/errors';
import { toCents } from '../../shared/money';
import { requireSettings } from '../settings/get-settings';
import { createExpectedIncomeInput } from './create-expected-income';
import { expectedIncome } from './expected-income.schema';
import { nextIncomeDate } from './next-income-date';

export const updateExpectedIncomeToolInput = createExpectedIncomeInput
  .omit({ currency: true })
  .partial()
  .extend({
    id: z.string().min(1),
    nextOn: isoDate.optional().describe('When the next one arrives (YYYY-MM-DD); the later ones count from it'),
  });

export const updateExpectedIncomeInput = updateExpectedIncomeToolInput.omit({ id: true });

/** Corrects an income the user expects. It has no movements of its own, so only the plan changes. */
export async function updateExpectedIncome(
  db: Db,
  userId: string,
  id: string,
  patch: z.infer<typeof updateExpectedIncomeInput>,
) {
  const owned = and(eq(expectedIncome.id, id), eq(expectedIncome.userId, userId));
  const item = found(await db.select().from(expectedIncome).where(owned).get(), 'expected_income_not_found');
  const today = todayIn((await requireSettings(db, userId)).timezone);
  const shownOn = nextIncomeDate(item.frequency, item.nextOn, today);
  const nextOn = patch.nextOn ?? shownOn;
  const frequency = patch.frequency ?? item.frequency;
  // The stored date is the anchor: Feb 28 may stand for the 31st, so it stays unless the dates change.
  const moves = nextOn !== shownOn || frequency !== item.frequency;
  const fields: Partial<typeof expectedIncome.$inferInsert> = {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.amount === undefined ? {} : { amountCents: toCents(patch.amount) }),
    ...(moves ? { frequency, nextOn } : {}),
  };
  if (Object.keys(fields).length > 0) await db.update(expectedIncome).set(fields).where(owned);
  return { id, nextOn: nextIncomeDate(frequency, nextOn, today) };
}
