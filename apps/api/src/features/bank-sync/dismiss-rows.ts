import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { bankSyncRow } from './bank-sync-row.schema'
import { MAX_INBOX_ROWS } from './accept-rows'

export const dismissRowsInput = z.object({
  rowIds: z.array(z.string().min(1)).min(1).max(MAX_INBOX_ROWS).describe('The inbox rows to leave out'),
})

export type DismissRowsInput = z.infer<typeof dismissRowsInput>

/**
 * Leaves the rows out on purpose (S5). A dismissed row is never offered again: the sync keeps the
 * unique row it already stored, so the next fetch of the same movement finds it dismissed.
 */
export async function dismissRows(db: Db, userId: string, input: DismissRowsInput): Promise<{ dismissed: number }> {
  const ids = [...new Set(input.rowIds)]
  let dismissed = 0
  // One of D1's 100 binds is reserved for the owner.
  for (let index = 0; index < ids.length; index += 99) {
    const rows = await db
      .update(bankSyncRow)
      .set({ status: 'dismissed' })
      .where(
        and(
          eq(bankSyncRow.userId, userId),
          eq(bankSyncRow.status, 'pending'),
          inArray(bankSyncRow.id, ids.slice(index, index + 99)),
        ),
      )
      .returning({ id: bankSyncRow.id })
    dismissed += rows.length
  }
  return { dismissed }
}
