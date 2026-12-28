import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema';
import { reopenTransferDueDate } from '../recurring-transfers/reopen-due-date';
import { transaction } from '../transactions/transaction.schema';
import { transfer } from './transfer.schema';

export const deleteTransferInput = z.object({ id: z.string().min(1) });

/**
 * Deletes a transfer recorded by mistake. Its fee and FX entries go with it, so both balances go
 * back to what they were: nothing else is stored, every balance is derived from these rows. One that
 * settled a recurring transfer puts its due date back, when it is the last one settled (#173).
 *
 * A transfer the inbox booked is refused instead: deleting it would leave its rows accepted, pointing
 * at nothing and with no movement behind them, so the money would vanish from both the ledger and the
 * inbox. Undo is the way out, because it puts the rows back to waiting (S5).
 */
export async function deleteTransfer(db: Db, userId: string, id: string) {
  const owned = found(
    await db
      .select({ id: transfer.id, recurringTransferId: transfer.recurringTransferId, paidDueOn: transfer.paidDueOn })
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
  if (inboxRow) throw new AppError('transfer_from_inbox_use_undo', 409);
  const reopen = await reopenTransferDueDate(db, userId, owned);
  const removals = [
    db.delete(transaction).where(and(eq(transaction.transferId, id), eq(transaction.userId, userId))),
    db.delete(transfer).where(and(eq(transfer.id, id), eq(transfer.userId, userId))),
  ] as const;
  const reopened = reopen ? (await db.batch([reopen.statement, ...removals]))[0] : [];
  if (!reopen) await db.batch(removals);
  return { id, deleted: true, reopenedOn: reopened[0]?.nextDueOn ?? null };
}
