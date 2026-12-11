import { and, eq } from 'drizzle-orm'
import type { Db } from '../../db'
import { AppError, found } from '../../shared/errors'
import { transfer } from '../transfers/transfer.schema'
import { bankSyncRow } from './bank-sync-row.schema'

/**
 * Undoes a transfer that came from the inbox (S5): its rows go back to waiting in the same batch that
 * deletes the transfer, so both halves reappear there and nothing is left half-booked.
 *
 * `bank_sync_row.transfer_id` is ON DELETE SET NULL, so deleting the transfer on its own would leave its
 * rows accepted, pointing at nothing and with no movement behind them: the money would vanish from both
 * the ledger and the inbox. A transfer that came from a movement restores it through
 * `transfers/undo-transfer-conversion.ts` instead, and is refused here.
 */
export async function undoInboxTransfer(db: Db, userId: string, id: string) {
  found(
    await db
      .select({ id: transfer.id })
      .from(transfer)
      .where(and(eq(transfer.id, id), eq(transfer.userId, userId)))
      .get(),
    'transfer_not_found',
  )
  const inboxRows = and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.transferId, id))
  const booked = await db.select({ id: bankSyncRow.id }).from(bankSyncRow).where(inboxRows)
  // No row behind it: the transfer was recorded by hand, or came from a movement.
  if (booked.length === 0) throw new AppError('transfer_not_from_inbox', 409)
  // One batch: the rows wait again exactly when the transfer they point at goes.
  await db.batch([
    db.update(bankSyncRow).set({ status: 'pending', transferId: null, pairRowId: null }).where(inboxRows),
    db.delete(transfer).where(and(eq(transfer.id, id), eq(transfer.userId, userId))),
  ])
  return { id, restored: booked.length }
}
