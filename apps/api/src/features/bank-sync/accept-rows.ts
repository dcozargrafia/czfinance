import { and, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import type { Locale } from '../../shared/locale'
import { fromCents } from '../../shared/money'
import { product } from '../accounts/account.schema'
import type { PushEffects } from '../push/send-push'
import { importTransactions, type ImportTransactionsCommand } from '../transactions/import-transactions'
import { transaction } from '../transactions/transaction.schema'
import { bankAccountLink } from './bank-account-link.schema'
import { bankSyncRow } from './bank-sync-row.schema'

/** One accept or dismiss per request: more than an import holds, and far more than a person sees. */
export const MAX_INBOX_ROWS = 500

export const acceptRowsInput = z.object({
  rowIds: z.array(z.string().min(1)).min(1).max(MAX_INBOX_ROWS).describe('The inbox rows to book'),
})

export type AcceptRowsInput = z.infer<typeof acceptRowsInput>

/** Why a row the caller sent was left alone. The reason is a code; the UI translates it. */
export type SkipReason = 'not_pending' | 'unmapped' | 'currency_mismatch' | 'duplicate'

export type AcceptRowsResult = { accepted: number; skipped: { id: string; reason: SkipReason }[] }

type AcceptedCandidate = {
  id: string
  type: 'income' | 'expense'
  amountCents: number
  bookedOn: string
  title: string | null
  description: string | null
  externalId: string
  currency: string
  productId: string | null
  productCurrency: string | null
}

/** The user's pending rows among those asked for, with the product and currency a booking needs. */
function pendingRows(db: Db, userId: string, ids: string[]) {
  return db
    .select({
      id: bankSyncRow.id,
      type: bankSyncRow.type,
      amountCents: bankSyncRow.amountCents,
      bookedOn: bankSyncRow.bookedOn,
      title: bankSyncRow.title,
      description: bankSyncRow.description,
      externalId: bankSyncRow.externalId,
      currency: bankAccountLink.currency,
      productId: bankAccountLink.productId,
      productCurrency: product.currency,
    })
    .from(bankSyncRow)
    .innerJoin(
      bankAccountLink,
      and(eq(bankAccountLink.id, bankSyncRow.linkId), eq(bankAccountLink.userId, bankSyncRow.userId)),
    )
    .leftJoin(product, and(eq(product.id, bankAccountLink.productId), eq(product.userId, userId)))
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending'), inArray(bankSyncRow.id, ids)))
}

/**
 * Marks the rows the import booked as accepted, each pointing at the movement its bank id became.
 * One statement: the movement is found by the id the row carries, and a row the import skipped
 * (a duplicate) gets no transaction, so it stays pending for the user to dismiss.
 */
async function markAccepted(db: Db, userId: string, rowIds: string[]) {
  await db.run(sql`
    update ${bankSyncRow}
    set ${sql.identifier(bankSyncRow.status.name)} = 'accepted',
        ${sql.identifier(bankSyncRow.transactionId.name)} = (
          select ${sql.identifier(transaction.id.name)} from ${transaction}
          where ${transaction.userId} = ${userId} and ${transaction.externalId} = ${bankSyncRow.externalId}
        )
    where ${bankSyncRow.userId} = ${userId}
      and ${bankSyncRow.status} = 'pending'
      and ${bankSyncRow.id} in (select value from json_each(${JSON.stringify(rowIds)}))
      and exists (
        select 1 from ${transaction}
        where ${transaction.userId} = ${userId} and ${transaction.externalId} = ${bankSyncRow.externalId}
      )
  `)
}

/**
 * Books the rows the user accepted (S5): each account's rows through the statement import, on the
 * product its link maps to and carrying the bank's movement id, so a second accept books nothing.
 * A row whose account is unmapped, or whose product took another currency since, is skipped with
 * the reason; a row the user already recorded is skipped as a duplicate and stays pending.
 */
export async function acceptRows(
  db: Db,
  userId: string,
  locale: Locale,
  input: AcceptRowsInput,
  effects?: PushEffects,
): Promise<AcceptRowsResult> {
  const ids = [...new Set(input.rowIds)]
  const skipped = new Map<string, SkipReason>()
  // One of D1's 100 binds is reserved for the owner.
  const candidates: AcceptedCandidate[] = []
  for (let index = 0; index < ids.length; index += 99) {
    candidates.push(...(await pendingRows(db, userId, ids.slice(index, index + 99))))
  }
  const byId = new Map(candidates.map((row) => [row.id, row]))
  // The request's rows that are not the user's pending rows: another user's, or already dealt with.
  for (const id of ids) if (!byId.has(id)) skipped.set(id, 'not_pending')

  const byProduct = new Map<string, AcceptedCandidate[]>()
  for (const row of candidates) {
    if (!row.productId) skipped.set(row.id, 'unmapped')
    else if (row.productCurrency !== row.currency) skipped.set(row.id, 'currency_mismatch')
    else byProduct.set(row.productId, [...(byProduct.get(row.productId) ?? []), row])
  }

  let accepted = 0
  for (const [productId, rows] of byProduct) {
    const command: ImportTransactionsCommand = {
      source: { type: 'product', id: productId },
      dryRun: false,
      rows: rows.map((row) => ({
        type: row.type,
        amount: fromCents(row.amountCents),
        occurredAt: row.bookedOn,
        title: row.title ?? undefined,
        description: row.description ?? undefined,
        externalId: row.externalId,
      })),
    }
    const preview = await importTransactions(db, userId, locale, command, effects)
    const booked: string[] = []
    preview.rows.forEach((row, index) => {
      if (row.duplicate) skipped.set(rows[index]!.id, 'duplicate')
      else booked.push(rows[index]!.id)
    })
    // Marked per product, right after its import: a later failure leaves this account consistent.
    if (booked.length) await markAccepted(db, userId, booked)
    accepted += preview.created
  }

  return {
    accepted,
    // The caller sees its own order, and the reason of every row it sent that booked nothing.
    skipped: ids.flatMap((id) => {
      const reason = skipped.get(id)
      return reason ? [{ id, reason }] : []
    }),
  }
}
