import { and, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { openSourcesGuard } from '../accounts/open-guard';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema';
import { reopenTransferDueDate } from '../recurring-transfers/reopen-due-date';
import { transaction } from '../transactions/transaction.schema';
import { isBookedByInbox } from './bank-lines';
import { returningRowIds } from './bank-charges';
import { transfer } from './transfer.schema';

export const deleteTransferInput = z.object({ id: z.string().min(1) });

/**
 * Deletes a transfer recorded by mistake. Its fee and FX entries go with it, so both balances go
 * back to what they were: nothing else is stored, every balance is derived from these rows. One that
 * settled a recurring transfer puts its due date back, when it is the last one settled (#173).
 *
 * One converted from bank movements sends their charges back to the inbox (#211), or they would be lost
 * from both: the sync never offers again a bank id it already stored. A user who does not want one
 * dismisses it there.
 *
 * A transfer the inbox booked is refused instead: deleting it would leave its rows accepted, pointing
 * at nothing and with no movement behind them, so the money would vanish from both the ledger and the
 * inbox. Undo is the way out, because it puts the rows back to waiting (S5). With its banks disconnected
 * there is no row left to undo, so it can be deleted, and the charges wait if a bank comes back (#220).
 * One recorded by hand that a charge joined is the user's to delete: the charge goes back to the inbox.
 */
export async function deleteTransfer(db: Db, userId: string, id: string) {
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
  // Read as a data reference, the way balances/get-balances.ts reads the transfer table.
  const inboxRow = await db
    .select({ id: bankSyncRow.id })
    .from(bankSyncRow)
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.transferId, id)))
    .get();
  if (inboxRow && isBookedByInbox(owned.bankLines)) throw new AppError('transfer_from_inbox_use_undo', 409);
  const reopen = await reopenTransferDueDate(db, userId, owned);
  const chargesAgain = db
    .update(bankSyncRow)
    .set({ status: 'pending', transferId: null })
    .where(
      and(
        eq(bankSyncRow.userId, userId),
        // The second half is a charge that joined a transfer recorded by hand (#242), or one that a sync
        // linked since the check above: its bank was just reconnected.
        or(sql`${bankSyncRow.id} in ${returningRowIds(userId, id)}`, eq(bankSyncRow.transferId, id)),
      ),
    )
    .returning({ id: bankSyncRow.id });
  const removals = [
    db.delete(transaction).where(and(eq(transaction.transferId, id), eq(transaction.userId, userId))),
    db.delete(transfer).where(and(eq(transfer.id, id), eq(transfer.userId, userId))),
  ] as const;
  // One batch, the removal last: the other two only apply while the transfer is there.
  const guard = openSourcesGuard(db, userId, { transferIds: [id] });
  const [, charges, reopened] = reopen
    ? await db.batch([guard, chargesAgain, reopen.statement, ...removals])
    : [null, (await db.batch([guard, chargesAgain, ...removals]))[1], []];
  return { id, deleted: true, reopenedOn: reopened[0]?.nextDueOn ?? null, backInInbox: charges.length > 0 };
}
