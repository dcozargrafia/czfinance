import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { nextDueDate } from '../recurring-expenses/next-due-date';
import { guardedDueDate, sameSchedule } from '../recurring-expenses/same-schedule';
import { recurringTransfer } from './recurring-transfer.schema';

/**
 * Moves the due date to its next occurrence only if nobody moved it first. One caller skips a
 * due date and another recognises the bank legs that settled it (S2), so both read the same rule:
 * the guarded statement is the decision, and losing it is a 409 for either of them.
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
  // Somebody else moved it already: this one is not the one that counts.
  if (advanced.length === 0) throw new AppError('recurring_transfer_already_confirmed', 409);
  return next;
}

/** The same move for the batch that books the transfer: it fails the whole batch when somebody moved it first. */
export const advanceInBatch = (db: Db, userId: string, item: typeof recurringTransfer.$inferSelect, next: string) =>
  db
    .update(recurringTransfer)
    .set({ nextDueOn: guardedDueDate(recurringTransfer, item, next) })
    .where(and(eq(recurringTransfer.id, item.id), eq(recurringTransfer.userId, userId)));
