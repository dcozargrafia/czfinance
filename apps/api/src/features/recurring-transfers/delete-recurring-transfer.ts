import { and, eq } from 'drizzle-orm'
import type { Db } from '../../db'
import { found } from '../../shared/errors'
import { recurringTransfer } from './recurring-transfer.schema'

/**
 * Deletes one of the caller's recurring transfers. The movements and transfers it already produced
 * stay: their `recurring_transfer_id` is set to null with the row.
 */
export async function deleteRecurringTransfer(db: Db, userId: string, id: string) {
  found(
    await db
      .select({ id: recurringTransfer.id })
      .from(recurringTransfer)
      .where(and(eq(recurringTransfer.id, id), eq(recurringTransfer.userId, userId)))
      .get(),
    'recurring_transfer_not_found',
  )
  await db
    .delete(recurringTransfer)
    .where(and(eq(recurringTransfer.id, id), eq(recurringTransfer.userId, userId)))
  return { id, deleted: true }
}
