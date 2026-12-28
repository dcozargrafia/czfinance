import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { nextDueDate } from '../recurring-expenses/next-due-date';
import { sameSchedule } from '../recurring-expenses/same-schedule';
import { recurringTransfer } from './recurring-transfer.schema';

/**
 * Moves the due date to its next occurrence only if nobody moved it first. One caller confirms a
 * due date by hand and another recognises the bank legs that settled it (S2), so both read the same
 * rule: the guarded statement is the decision, and losing it is a 409 for either of them.
 */
export async function advanceRecurringTransfer(
  db: Db,
  userId: string,
  item: typeof recurringTransfer.$inferSelect,
  mark: { skippedOn?: string } = {},
) {
  const next = nextDueDate(item.startsOn, item.nextDueOn, item.frequency);
  const advanced = await db
    .update(recurringTransfer)
    .set({ nextDueOn: next, ...mark })
    .where(
      and(
        eq(recurringTransfer.id, item.id),
        eq(recurringTransfer.userId, userId),
        sameSchedule(recurringTransfer, item),
      ),
    )
    .returning({ nextDueOn: recurringTransfer.nextDueOn });
  // Somebody else moved it already: this confirmation (or skip) is not the one that counts.
  if (advanced.length === 0) throw new AppError('recurring_transfer_already_confirmed', 409);
  return next;
}
