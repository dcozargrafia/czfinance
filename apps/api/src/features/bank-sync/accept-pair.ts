import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { startOfDayIn } from '../../shared/day-range'
import { AppError, found } from '../../shared/errors'
import { fromCents } from '../../shared/money'
import { requireSettings } from '../settings/get-settings'
import { transferRows, type CreateTransferInput } from '../transfers/create-transfer'
import { transfer } from '../transfers/transfer.schema'
import { transaction } from '../transactions/transaction.schema'
import { product } from '../accounts/account.schema'
import { bankAccountLink } from './bank-account-link.schema'
import { bankSyncRow } from './bank-sync-row.schema'
import { isSuggestedPair } from './suggest-pairs'

export const acceptPairInput = z
  .object({
    expenseRowId: z.string().min(1).describe('The row the money left on'),
    incomeRowId: z.string().min(1).describe('The row the same amount arrived on'),
  })
  .describe('The two halves of one transfer between the user’s own accounts')

export type AcceptPairInput = z.infer<typeof acceptPairInput>

/** The row with the account it came from, only while it still waits in the inbox. */
function pendingRow(db: Db, userId: string, id: string) {
  return db
    .select({
      id: bankSyncRow.id,
      type: bankSyncRow.type,
      amountCents: bankSyncRow.amountCents,
      bookedOn: bankSyncRow.bookedOn,
      currency: bankAccountLink.currency,
      linkId: bankAccountLink.id,
      productId: bankAccountLink.productId,
      productCurrency: product.currency,
    })
    .from(bankSyncRow)
    .innerJoin(
      bankAccountLink,
      and(eq(bankAccountLink.id, bankSyncRow.linkId), eq(bankAccountLink.userId, bankSyncRow.userId)),
    )
    .leftJoin(product, and(eq(product.id, bankAccountLink.productId), eq(product.userId, userId)))
    .where(
      and(
        eq(bankSyncRow.id, id),
        eq(bankSyncRow.userId, userId),
        eq(bankSyncRow.status, 'pending'),
      ),
    )
    .get()
}

/**
 * Books the two halves of a transfer between the user's own accounts as ONE transfer (S6, D3),
 * never as an income and an expense: the money left one account and arrived at another, so nothing
 * was earned or spent. Both rows are marked accepted in the same batch that writes the transfer, so
 * a failure leaves neither booked nor accepted, and a second accept finds nothing pending.
 *
 * Only the shape the inbox suggests is accepted: opposite types, the same amount and currency, two
 * different accounts, booked within a day of each other.
 */
export async function acceptPair(db: Db, userId: string, input: AcceptPairInput): Promise<{ transferId: string }> {
  const expense = found(await pendingRow(db, userId, input.expenseRowId), 'bank_sync_row_not_found')
  const income = found(await pendingRow(db, userId, input.incomeRowId), 'bank_sync_row_not_found')
  if (!isSuggestedPair(expense, income)) throw new AppError('bank_pair_not_suggested')
  if (!expense.productId || !income.productId) throw new AppError('bank_sync_row_unmapped')
  // The product's currency can change while the row waits; booking then would use the wrong money.
  if (expense.productCurrency !== expense.currency || income.productCurrency !== income.currency)
    throw new AppError('bank_product_currency_mismatch')

  const transferInput: CreateTransferInput = {
    from: { type: 'product', id: expense.productId },
    to: { type: 'product', id: income.productId },
    amount: fromCents(expense.amountCents),
    // The day the money left the origin account, in the user's timezone.
    sentAt: startOfDayIn((await requireSettings(db, userId)).timezone, expense.bookedOn).toISOString(),
  }
  const id = crypto.randomUUID()
  const { values, linked } = await transferRows(db, userId, id, transferInput)
  const accept = (rowId: string, pairRowId: string) =>
    db
      .update(bankSyncRow)
      .set({ status: 'accepted', pairRowId })
      .where(and(eq(bankSyncRow.id, rowId), eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending')))
  await db.batch([
    db.insert(transfer).values(values),
    ...(linked.length ? [db.insert(transaction).values(linked)] : []),
    accept(expense.id, income.id),
    accept(income.id, expense.id),
  ])
  return { transferId: id }
}
