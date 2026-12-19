import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { log } from '../../shared/log';
import { previousDueDate } from '../recurring-transfers/previous-due-date';
import { inDueWindow } from '../recurring-transfers/recognize-recurring-transfer';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { transfer } from '../transfers/transfer.schema';
import { bankSyncRow } from './bank-sync-row.schema';

/** One waiting row of the transfer being undone: the day the bank booked it decides its due date. */
type BookedRow = { id: string; bookedOn: string };

const logKept = (
  userId: string,
  transferId: string,
  recurringTransferId: string,
  fields: Record<string, unknown> = {},
) => log.info('recurring_transfer_undo_due_kept', { userId, transferId, recurringTransferId, ...fields });

/**
 * The guarded statement that puts back the due date the undone transfer paid, or null when the row
 * is not on it any more.
 *
 * The recognition advanced the row one step from the date the transfer settled, so that date is the
 * occurrence before the row's current one. It is the date the transfer paid only while it still sits
 * inside the days-around-the-booking window the recognition matched: a later confirm or skip puts a
 * whole frequency between them, which leaves the window, and the row keeps its newer date. Undoing a
 * transfer therefore never rewinds a decision the user already made.
 */
async function dueDateToRestore(
  db: Db,
  userId: string,
  transferId: string,
  recurringTransferId: string,
  booked: BookedRow[],
) {
  const item = await db
    .select({
      startsOn: recurringTransfer.startsOn,
      nextDueOn: recurringTransfer.nextDueOn,
      frequency: recurringTransfer.frequency,
    })
    .from(recurringTransfer)
    .where(and(eq(recurringTransfer.id, recurringTransferId), eq(recurringTransfer.userId, userId)))
    .get();
  // The definition is gone: there is no schedule left to put a date back into.
  if (!item) return null;
  const paidDay = previousDueDate(item.startsOn, item.nextDueOn, item.frequency);
  if (paidDay === undefined || !booked.some((row) => inDueWindow(paidDay, row.bookedOn))) {
    logKept(userId, transferId, recurringTransferId, {
      nextDueOn: item.nextDueOn,
      bookedOn: booked.map((row) => row.bookedOn),
    });
    return null;
  }
  // The statement is the guard, as in advance(): a date moved after this read is never overwritten.
  const statement = db
    .update(recurringTransfer)
    .set({ nextDueOn: paidDay })
    .where(
      and(
        eq(recurringTransfer.id, recurringTransferId),
        eq(recurringTransfer.userId, userId),
        eq(recurringTransfer.nextDueOn, item.nextDueOn),
      ),
    );
  // An object, never the bare builder: awaiting it would run the query outside the batch.
  return { recurringTransferId, statement };
}

/**
 * Undoes a transfer that came from the inbox (S5): its rows go back to waiting in the same batch that
 * deletes the transfer, so both halves reappear there and nothing is left half-booked.
 *
 * `bank_sync_row.transfer_id` is ON DELETE SET NULL, so deleting the transfer on its own would leave its
 * rows accepted, pointing at nothing and with no movement behind them: the money would vanish from both
 * the ledger and the inbox. A transfer that came from a movement restores it through
 * `transfers/undo-transfer-conversion.ts` instead, and is refused here.
 *
 * A transfer the inbox recognised as a due recurring transfer (S2) also holds one due date of that
 * schedule: the same batch puts that date back, so undoing an accept never silently skips a cycle.
 */
export async function undoInboxTransfer(db: Db, userId: string, id: string) {
  const owned = found(
    await db
      .select({ id: transfer.id, recurringTransferId: transfer.recurringTransferId })
      .from(transfer)
      .where(and(eq(transfer.id, id), eq(transfer.userId, userId)))
      .get(),
    'transfer_not_found',
  );
  const inboxRows = and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.transferId, id));
  const booked = await db
    .select({ id: bankSyncRow.id, bookedOn: bankSyncRow.bookedOn })
    .from(bankSyncRow)
    .where(inboxRows);
  // No row behind it: the transfer was recorded by hand, or came from a movement.
  if (booked.length === 0) throw new AppError('transfer_not_from_inbox', 409);
  const rowsAgain = db
    .update(bankSyncRow)
    .set({ status: 'pending', transferId: null, pairRowId: null })
    .where(inboxRows);
  const remove = db.delete(transfer).where(and(eq(transfer.id, id), eq(transfer.userId, userId)));
  const due =
    owned.recurringTransferId === null
      ? null
      : await dueDateToRestore(db, userId, id, owned.recurringTransferId, booked);
  const statements = [rowsAgain, remove, ...(due ? [due.statement] : [])].map((query) => query.toSQL());
  // One batch: the rows wait again exactly when the transfer they point at goes.
  const results = await db.$client.batch(statements.map(({ sql, params }) => db.$client.prepare(sql).bind(...params)));
  // A date moved between the read and this batch matched no row: the newer date stands.
  if (due && !results[2]?.meta.changes) logKept(userId, id, due.recurringTransferId);
  return { id, restored: booked.length };
}
