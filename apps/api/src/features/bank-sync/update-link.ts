import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { AppError, found } from '../../shared/errors'
import { resolveSource } from '../accounts/source'
import { bankAccountLink } from './bank-account-link.schema'
import { refuseGuest } from './refuse-guest'

export const updateLinkInput = z.object({ productId: z.string().min(1).nullable() })

/**
 * Maps a bank account to one of the user's products, or unmaps it with null. The product has to be
 * the user's own and hold the account's currency: a link pays into that product, and currencies
 * never mix.
 */
export async function updateLink(
  db: Db,
  userId: string,
  linkId: string,
  input: z.infer<typeof updateLinkInput>,
): Promise<{ id: string; productId: string | null }> {
  await refuseGuest(db, userId)
  const link = found(
    await db
      .select({ currency: bankAccountLink.currency })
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
  return { id: linkId, productId: input.productId }
}
