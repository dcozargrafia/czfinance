import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { log } from '../../shared/log';
import { openSourcesGuard } from '../accounts/open-guard';
import { reopenTransferDueDate } from '../recurring-transfers/reopen-due-date';
import { isBookedByInbox } from '../transfers/bank-lines';
import { transfer } from '../transfers/transfer.schema';
import { bankSyncRow } from './bank-sync-row.schema';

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
 * schedule: the same batch puts that date back, so undoing an accept never silently skips a cycle. A
 * later confirm or skip keeps the newer date, which is logged.
 */
export async function undoInboxTransfer(db: Db, userId: string, id: string) {
  const owned = found(
    await db
      .select({
        id: transfer.id,
        recurringTransferId: transfer.recurringTransferId,
        paidDueOn: transfer.paidDueOn,
        bankLines: transfer.bankLines,
      })
      .from(transfer)
      .where(and(eq(transfer.id, id), eq(transfer.userId, userId)))
      .get(),
    'transfer_not_found',
  );
  const inboxRows = and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.transferId, id));
  const booked = await db.select({ id: bankSyncRow.id }).from(bankSyncRow).where(inboxRows);
  // No row behind it, or only charges that joined it: the user recorded the transfer, or it came from a movement.
  if (booked.length === 0 || !isBookedByInbox(owned.bankLines)) throw new AppError('transfer_not_from_inbox', 409);
  const rowsAgain = db
    .update(bankSyncRow)
    .set({ status: 'pending', transferId: null, pairRowId: null })
    .where(inboxRows);
  const remove = db.delete(transfer).where(and(eq(transfer.id, id), eq(transfer.userId, userId)));
  const reopen = await reopenTransferDueDate(db, userId, owned);
  // One batch: the rows wait again exactly when the transfer they point at goes.
  const guard = openSourcesGuard(db, userId, { transferIds: [id] });
  const reopened = reopen ? (await db.batch([guard, reopen.statement, rowsAgain, remove]))[1] : [];
  if (!reopen) await db.batch([guard, rowsAgain, remove]);
  if (owned.recurringTransferId && reopened.length === 0)
    log.info('recurring_transfer_undo_due_kept', {
      userId,
      transferId: id,
      recurringTransferId: owned.recurringTransferId,
      paidDueOn: owned.paidDueOn,
    });
  return { id, restored: booked.length };
}
