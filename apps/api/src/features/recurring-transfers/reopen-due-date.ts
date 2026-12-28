import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { reopenedDueDate } from '../recurring-expenses/next-due-date';
import { sameSchedule } from '../recurring-expenses/same-schedule';
import { transfer } from '../transfers/transfer.schema';
import { recurringTransfer } from './recurring-transfer.schema';

/**
 * The statement that puts back the due date a transfer settled, for the batch that removes that
 * transfer; null when the schedule stays where it is. It goes before the removal: it only applies
 * while the transfer is there, so a repeated request never rewinds a due date paid again since.
 */
export async function reopenTransferDueDate(
  db: Db,
  userId: string,
  settled: Pick<typeof transfer.$inferSelect, 'id' | 'recurringTransferId' | 'paidDueOn'>,
) {
  if (!settled.recurringTransferId || !settled.paidDueOn) return null;
  const owned = and(eq(recurringTransfer.id, settled.recurringTransferId), eq(recurringTransfer.userId, userId));
  const item = await db.select().from(recurringTransfer).where(owned).get();
  const dueOn = reopenedDueDate(item, settled.paidDueOn);
  if (!item || !dueOn) return null;
  const statement = db
    .update(recurringTransfer)
    .set({ nextDueOn: dueOn })
    .where(
      and(
        owned,
        sameSchedule(recurringTransfer, item),
        sql`exists (select 1 from ${transfer} where ${transfer.id} = ${settled.id} and ${transfer.userId} = ${userId})`,
      ),
    )
    .returning({ nextDueOn: recurringTransfer.nextDueOn });
  // An object, never the bare builder: awaiting it would run the query outside the batch.
  return { statement };
}
