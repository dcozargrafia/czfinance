import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { openSourcesGuard } from '../accounts/open-guard';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema';
import { reopenedDueDate } from '../recurring-expenses/next-due-date';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { sameSchedule } from '../recurring-expenses/same-schedule';
import { transaction } from './transaction.schema';
import { editableTransaction } from './update-transaction';

export const deleteTransactionInput = z.object({ id: z.string().min(1) });

type Movement = typeof transaction.$inferSelect;

/**
 * Deletes a movement recorded by mistake. A movement of another user is not found.
 *
 * A charge accepted from the inbox goes back there (#207), or it would be lost from both: the sync
 * never offers again a bank id it already stored. A user who does not want it dismisses it there.
 * One that paid a recurring expense undoes that payment too (#173): the due date waits again when it
 * is the last one settled.
 */
export async function deleteTransaction(db: Db, userId: string, id: string) {
  const movement = await editableTransaction(db, userId, id);
  const remove = db.delete(transaction).where(and(eq(transaction.id, id), eq(transaction.userId, userId)));
  const chargeAgain = db
    .update(bankSyncRow)
    .set({ status: 'pending', transactionId: null })
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.transactionId, id)))
    .returning({ id: bankSyncRow.id });
  const reopen = movement.recurringExpenseId
    ? await reopenBill(db, userId, movement, movement.recurringExpenseId)
    : null;
  const guard = openSourcesGuard(db, userId, { transactionIds: [id] });
  // One batch, the removal last: the other two only apply while the movement is there.
  const [, charges, reopened] = reopen
    ? await db.batch([guard, chargeAgain, reopen.statement, remove])
    : [null, (await db.batch([guard, chargeAgain, remove]))[1], []];
  return { id, deleted: true, reopenedOn: reopened[0]?.nextDueOn ?? null, backInInbox: charges.length > 0 };
}

/**
 * The statement that puts back the due date the movement paid, or null when the bill stays where it
 * is. Guarded on the movement too, so a repeated delete never rewinds a due date paid again since.
 */
async function reopenBill(db: Db, userId: string, movement: Movement, billId: string) {
  const owned = and(eq(recurringExpense.id, billId), eq(recurringExpense.userId, userId));
  const bill = await db.select().from(recurringExpense).where(owned).get();
  const dueOn = reopenedDueDate(bill, movement.paidDueOn);
  if (!bill || !dueOn) return null;
  const statement = db
    .update(recurringExpense)
    .set({ nextDueOn: dueOn })
    .where(
      and(
        owned,
        sameSchedule(recurringExpense, bill),
        sql`exists (select 1 from ${transaction} where ${transaction.id} = ${movement.id} and ${transaction.userId} = ${userId})`,
      ),
    )
    .returning({ nextDueOn: recurringExpense.nextDueOn });
  // An object, never the bare builder: awaiting it would run the query outside the batch.
  return { statement };
}
