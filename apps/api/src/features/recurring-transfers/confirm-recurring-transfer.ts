import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { startOfDayIn } from '../../shared/day-range'
import { todayIn } from '../../shared/dates'
import { AppError, found } from '../../shared/errors'
import { fromCents } from '../../shared/money'
import { resolveSource } from '../accounts/source'
import type { PushEffects } from '../push/send-push'
import { nextDueDate } from '../recurring-expenses/next-due-date'
import { requireSettings } from '../settings/get-settings'
import { transaction } from '../transactions/transaction.schema'
import { transferRows, type CreateTransferInput } from '../transfers/create-transfer'
import { transfer } from '../transfers/transfer.schema'
import { recurringTransfer } from './recurring-transfer.schema'

export const confirmRecurringTransferInput = z.object({
  id: z.string().min(1),
  amountCents: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Integer cents, positive; defaults to the row's amount and never changes the row"),
})

export const skipRecurringTransferInput = z.object({ id: z.string().min(1) })

async function loadOwned(db: Db, userId: string, id: string) {
  return found(
    await db
      .select()
      .from(recurringTransfer)
      .where(and(eq(recurringTransfer.id, id), eq(recurringTransfer.userId, userId)))
      .get(),
    'recurring_transfer_not_found',
  )
}

/** Advances the due date only if nobody else did it first (guards a double click). */
async function advance(db: Db, userId: string, item: typeof recurringTransfer.$inferSelect) {
  const next = nextDueDate(item.startsOn, item.nextDueOn, item.frequency)
  const advanced = await db
    .update(recurringTransfer)
    .set({ nextDueOn: next })
    .where(
      and(
        eq(recurringTransfer.id, item.id),
        eq(recurringTransfer.userId, userId),
        eq(recurringTransfer.nextDueOn, item.nextDueOn),
      ),
    )
    .returning({ nextDueOn: recurringTransfer.nextDueOn })
  // Somebody else moved it already: this confirmation (or skip) is not the one that counts.
  if (advanced.length === 0) throw new AppError('recurring_transfer_already_confirmed', 409)
  return next
}

/** One side of the row as the transfer writer reads it; a card is never a side (S3). */
const sideOf = (productId: string | null, cashWalletId: string | null) =>
  productId
    ? ({ type: 'product', id: productId } as const)
    : ({ type: 'cash_wallet', id: cashWalletId! } as const)

/**
 * The transfer this due date settles: the row's two sources, the amount for this occurrence
 * (S4: editable at confirm, the row keeps its default), booked at the start of today.
 */
async function transferInputFor(
  db: Db,
  userId: string,
  item: typeof recurringTransfer.$inferSelect,
  amountCents: number,
): Promise<CreateTransferInput> {
  const from = sideOf(item.fromProductId, item.fromCashWalletId)
  const to = sideOf(item.toProductId, item.toCashWalletId)
  const [origin, destination] = await Promise.all([resolveSource(db, userId, from), resolveSource(db, userId, to)])
  const timeZone = (await requireSettings(db, userId)).timezone
  return {
    from,
    to,
    amount: fromCents(amountCents),
    // A transfer booked by hand happened today, in the user's own timezone.
    sentAt: startOfDayIn(timeZone, todayIn(timeZone)).toISOString(),
    // The money never left the bank only when both sides are in the same currency at the same bank;
    // a cash wallet has no bank, so a leg through cash or another bank waits to be received.
    inTransit: !(origin.currency === destination.currency && origin.bankId === destination.bankId),
  }
}

/** Books the due transfer between the row's two sources and moves to the next due date (S1, S4). */
export async function confirmRecurringTransfer(
  db: Db,
  userId: string,
  input: z.infer<typeof confirmRecurringTransferInput>,
  effects?: PushEffects,
) {
  const item = await loadOwned(db, userId, input.id)
  const id = crypto.randomUUID()
  const { values, linked } = await transferRows(
    db,
    userId,
    id,
    await transferInputFor(db, userId, item, input.amountCents ?? item.amountCents),
  )
  // The date moves first, so a second click finds it already moved and stops. If the transfer then
  // fails, the date goes back where it was: the due date waits to be confirmed again.
  const next = await advance(db, userId, item)
  try {
    const insertTransfer = db.insert(transfer).values({ ...values, recurringTransferId: item.id })
    // One batch: the transfer and its linked entries are written together or not at all.
    if (linked.length) await db.batch([insertTransfer, db.insert(transaction).values(linked)])
    else await insertTransfer
    await effects?.notify('transfer')
    return { transferId: id, nextDueOn: next }
  } catch (error) {
    await db
      .update(recurringTransfer)
      .set({ nextDueOn: item.nextDueOn })
      .where(and(eq(recurringTransfer.id, item.id), eq(recurringTransfer.nextDueOn, next)))
    throw error
  }
}

export async function skipRecurringTransfer(
  db: Db,
  userId: string,
  input: z.infer<typeof skipRecurringTransferInput>,
) {
  return { nextDueOn: await advance(db, userId, await loadOwned(db, userId, input.id)) }
}
