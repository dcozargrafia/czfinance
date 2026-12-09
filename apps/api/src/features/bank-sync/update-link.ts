import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { AppError, found } from '../../shared/errors'
import { log } from '../../shared/log'
import { resolveSource } from '../accounts/source'
import { bankAccountLink } from './bank-account-link.schema'
import { refuseGuest } from './refuse-guest'
import { syncMappedLink } from './sync-bank-accounts'

export const updateLinkInput = z.object({ productId: z.string().min(1).nullable() })

export type UpdateLinkResult = {
  id: string
  productId: string | null
  /** The first fetch an account gets when it is mapped; null when this request fetched nothing. */
  firstSync: 'done' | 'failed' | null
}

/**
 * Maps a bank account to one of the user's products, or unmaps it with null. The product has to be
 * the user's own and hold the account's currency: a link pays into that product, and currencies
 * never mix. Mapping an account for the first time fetches its last 90 days here, with the user
 * present; a fetch that fails never undoes the mapping, the response says it did not finish.
 */
export async function updateLink(
  db: Db,
  userId: string,
  linkId: string,
  input: z.infer<typeof updateLinkInput>,
  secret: string | undefined,
): Promise<UpdateLinkResult> {
  await refuseGuest(db, userId)
  const link = found(
    await db
      .select({ currency: bankAccountLink.currency, productId: bankAccountLink.productId })
      .from(bankAccountLink)
      .where(and(eq(bankAccountLink.id, linkId), eq(bankAccountLink.userId, userId)))
      .get(),
    'bank_account_link_not_found',
  )
  if (input.productId !== null) {
    const source = await resolveSource(db, userId, { type: 'product', id: input.productId })
    if (source.currency !== link.currency) throw new AppError('bank_product_currency_mismatch', 400)
  }
  await db
    .update(bankAccountLink)
    .set({ productId: input.productId })
    .where(and(eq(bankAccountLink.id, linkId), eq(bankAccountLink.userId, userId)))

  // Only a link that was out of the sync fetches: remapping one keeps the rows it already brought.
  if (input.productId === null || link.productId !== null) return { id: linkId, productId: input.productId, firstSync: null }
  try {
    return { id: linkId, productId: input.productId, firstSync: await syncMappedLink(db, userId, linkId, secret) }
  } catch (error) {
    // The mapping is already saved and the user can still review what a later run brings.
    log.error('bank_sync.first_fetch_failed', { job: 'bank_sync', linkId, error })
    return { id: linkId, productId: input.productId, firstSync: 'failed' }
  }
}
