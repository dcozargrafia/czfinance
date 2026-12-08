import { and, eq, isNull, lte } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { isoDateTime } from '../../shared/dates'
import { AppError, found } from '../../shared/errors'
import type { PushEffects } from '../push/send-push'
import { transfer } from './transfer.schema'

export const markTransferReceivedInput = z.object({
  id: z.string().min(1),
  receivedAt: isoDateTime.optional().describe('Arrival time; defaults to now'),
})

export async function markTransferReceived(
  db: Db,
  userId: string,
  input: z.infer<typeof markTransferReceivedInput>,
  effects?: PushEffects,
) {
  const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date()
  // The guard is in the write itself: two calls at once cannot both mark it received.
  const owned = and(eq(transfer.id, input.id), eq(transfer.userId, userId))
  const updated = await db
    .update(transfer)
    .set({ receivedAt })
    .where(and(owned, isNull(transfer.receivedAt), lte(transfer.sentAt, receivedAt)))
    .returning({ id: transfer.id })
  if (updated.length === 0) {
    const row = found(
      await db
        .select({ receivedAt: transfer.receivedAt, sentAt: transfer.sentAt })
        .from(transfer)
        .where(owned)
        .get(),
      'transfer_not_found',
    )
    if (!row.receivedAt && receivedAt < row.sentAt) throw new AppError('invalid_input', 400)
    throw new AppError('transfer_already_received', 409)
  }
  await effects?.notify('transfer_received')
  return { id: input.id, receivedAt: receivedAt.toISOString() }
}
