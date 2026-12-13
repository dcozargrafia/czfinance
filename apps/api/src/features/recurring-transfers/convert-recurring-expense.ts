import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { AppError, found } from '../../shared/errors'
import { sourceKey } from '../../shared/source-key'
import { resolveSource, sourceColumns, sourceRefOf } from '../accounts/source'
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema'
import { transaction } from '../transactions/transaction.schema'
import { recurringTransferSide } from './create-recurring-transfer'
import { recurringTransfer } from './recurring-transfer.schema'

export const convertRecurringExpenseInput = z.object({
  id: z.string().min(1).describe('The recurring expense that becomes a recurring transfer'),
  to: recurringTransferSide.describe("Destination: one of the user's own products or cash wallets, never a card"),
  history: z
    .enum(['keep', 'convert'])
    .describe(
      "What the movements already confirmed become: 'keep' leaves them as expenses and only unlinks them; 'convert' is not available yet",
    ),
})

export type ConvertRecurringExpenseInput = z.infer<typeof convertRecurringExpenseInput>

/**
 * Turns a whole recurring expense into a recurring transfer that keeps its schedule (S7, "keep the
 * history"). The expense stops, so its past movements — unlinked in the same write — are no longer
 * blocked by `assertConvertible` and can become transfers on their own; neither the movements nor the
 * expense row are deleted, and `converted_from_id` keeps the audit trail.
 */
export async function convertRecurringExpense(
  db: Db,
  userId: string,
  input: ConvertRecurringExpenseInput,
): Promise<{ recurringTransferId: string }> {
  // Rewriting the past movements into transfers is the second branch of S7 and a later slice.
  if (input.history !== 'keep') throw new AppError('recurring_conversion_history_unsupported', 400)

  const item = found(
    await db
      .select()
      .from(recurringExpense)
      .where(and(eq(recurringExpense.id, input.id), eq(recurringExpense.userId, userId)))
      .get(),
    'recurring_not_found',
  )
  if (!item.active) throw new AppError('recurring_inactive', 409)
  // A card payment is debt taken on, not money moving between the user's own accounts (answer 3).
  if (item.cardId) throw new AppError('recurring_transfer_card_origin', 400)

  const from = sourceRefOf(item)
  const to = await resolveSource(db, userId, input.to)
  if (sourceKey(from) === sourceKey(input.to)) throw new AppError('same_source')
  // One fixed amount in one currency, as in create_recurring_transfer: the confirmation writes a plain
  // transfer between the two sides, so the destination has to hold the expense's currency.
  if (to.currency !== item.currency) throw new AppError('invalid_input', 400)

  const origin = sourceColumns(from)
  const destination = sourceColumns(input.to)
  const recurringTransferId = crypto.randomUUID()
  // One batch: the transfer, the expense stopping and its movements losing the link land together, so
  // a failure never leaves the expense converted halfway (D1 runs a batch as one transaction).
  await db.batch([
    db.insert(recurringTransfer).values({
      id: recurringTransferId,
      userId,
      name: item.name,
      amountCents: item.amountCents,
      currency: item.currency,
      fromProductId: origin.productId,
      fromCashWalletId: origin.cashWalletId,
      toProductId: destination.productId,
      toCashWalletId: destination.cashWalletId,
      frequency: item.frequency,
      startsOn: item.startsOn,
      nextDueOn: item.nextDueOn,
      // The same due date is still being waited on: if the bill reminder already announced it, the
      // transfer must not announce it again under its own event.
      notifiedOn: item.notifiedOn,
      convertedFromId: item.id,
    }),
    db
      .update(recurringExpense)
      .set({ active: false })
      .where(and(eq(recurringExpense.id, item.id), eq(recurringExpense.userId, userId))),
    db
      .update(transaction)
      .set({ recurringExpenseId: null })
      .where(and(eq(transaction.recurringExpenseId, item.id), eq(transaction.userId, userId))),
  ])
  return { recurringTransferId }
}
