import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { log } from '../../shared/log';
import { assertSourceOpen, openSourcesGuard } from '../accounts/open-guard';
import { resolveSource } from '../accounts/source';
import type { WaitUntil } from '../push/send-push';
import { bankAccountLink } from './bank-account-link.schema';
import { coversPsuHeaders } from './psu-headers';
import { refuseGuest } from './refuse-guest';
import { requiredPsuHeaders } from './required-psu-headers';
import { syncMappedLink } from './sync-bank-accounts';

export const updateLinkInput = z.object({ productId: z.string().min(1).nullable() });

export type UpdateLinkResult = {
  id: string;
  productId: string | null;
  /** The first fetch an account gets when it is mapped; null when this request fetched nothing. */
  firstSync: 'done' | 'failed' | null;
};

/**
 * Maps a bank account to one of the user's products, or unmaps it with null. The product has to be
 * the user's own and hold the account's currency: a link pays into that product, and currencies
 * never mix. Mapping an account for the first time fetches its last 90 days here, with the user
 * present; a fetch that fails never undoes the mapping, the response says it did not finish.
 *
 * The fetch takes 15-19 s, longer than a reloading browser keeps its request open, so it is also
 * handed to the Worker's `waitUntil`: the runtime finishes it after the client goes away, and only
 * then does the first 90 days reach the inbox.
 */
export async function updateLink(
  db: Db,
  userId: string,
  linkId: string,
  input: z.infer<typeof updateLinkInput>,
  secret: string | undefined,
  waitUntil?: WaitUntil,
  psuHeaders: Record<string, string> = {},
): Promise<UpdateLinkResult> {
  await refuseGuest(db, userId);
  const link = found(
    await db
      .select({
        currency: bankAccountLink.currency,
        productId: bankAccountLink.productId,
        connectionId: bankAccountLink.connectionId,
      })
      .from(bankAccountLink)
      .where(and(eq(bankAccountLink.id, linkId), eq(bankAccountLink.userId, userId)))
      .get(),
    'bank_account_link_not_found',
  );
  if (input.productId !== null) {
    const source = await resolveSource(db, userId, { type: 'product', id: input.productId });
    assertSourceOpen(source);
    if (source.currency !== link.currency) throw new AppError('bank_product_currency_mismatch', 400);
  }

  // Only a link that was out of the sync fetches: remapping one keeps the rows it already brought.
  const firstFetch = input.productId !== null && link.productId === null;
  if (firstFetch) {
    // The bank says which PSU headers it needs, and a set that cannot cover them would spend quota
    // on a call the bank refuses: the request fails before anything is written (D-A). A list we
    // could not read is not a refusal, so the mapping keeps the fetch it always had.
    const required = await requiredPsuHeaders(db, userId, link.connectionId, secret);
    if (required !== null && !coversPsuHeaders(required, psuHeaders))
      throw new AppError('bank_psu_headers_required', 422);
  }

  await db.batch([
    openSourcesGuard(db, userId, { sources: input.productId ? [{ type: 'product', id: input.productId }] : [] }),
    db
      .update(bankAccountLink)
      .set({ productId: input.productId })
      .where(and(eq(bankAccountLink.id, linkId), eq(bankAccountLink.userId, userId))),
  ]);

  if (!firstFetch) return { id: linkId, productId: input.productId, firstSync: null };
  // Catching here, before either consumer sees it, is what lets the same promise be handed to the
  // Worker and awaited by the response without a rejection escaping either of them.
  const firstSync = syncMappedLink(db, userId, linkId, secret, new Date(), psuHeaders).catch((error: unknown) => {
    // The mapping is already saved and the user can still review what a later run brings.
    log.error('bank_sync.first_fetch_failed', { job: 'bank_sync', linkId, error });
    return 'failed' as const;
  });
  waitUntil?.(firstSync.then(() => undefined));
  return { id: linkId, productId: input.productId, firstSync: await firstSync };
}
