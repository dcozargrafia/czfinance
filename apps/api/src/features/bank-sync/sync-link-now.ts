import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import type { WaitUntil } from '../push/send-push';
import { bankAccountLink } from './bank-account-link.schema';
import { coversPsuHeaders } from './psu-headers';
import { refuseGuest } from './refuse-guest';
import { requiredPsuHeaders } from './required-psu-headers';
import { syncOneLink } from './sync-bank-accounts';

export type SyncNowResult = {
  id: string;
  /** `failed` is a sync that ran and brought nothing: the link has no live consent or no readable key. */
  firstSync: 'done' | 'failed';
  /** The movements new to the inbox; they wait there until the user accepts them. */
  movements: number;
  /** Booked movements the bank sent without an id yet: not stored, and on their way in a later sync. */
  unconfirmed: number;
};

/**
 * The "Sync now" button (S1): one account, fetched with the user present, so the call spends the
 * attended quota instead of the small unattended one. The daily sync stays the main path; this only
 * complements it, and it is the same single-link run the mapping request uses.
 *
 * A link that is not the caller's answers 404 before the bank is touched at all (S4), and the fetch
 * takes longer than a reloading browser waits, so it is handed to the Worker's `waitUntil` as well.
 */
export async function syncLinkNow(
  db: Db,
  userId: string,
  linkId: string,
  secret: string | undefined,
  psuHeaders: Record<string, string>,
  waitUntil?: WaitUntil,
): Promise<SyncNowResult> {
  await refuseGuest(db, userId);
  const link = found(
    await db
      .select({ connectionId: bankAccountLink.connectionId })
      .from(bankAccountLink)
      .where(and(eq(bankAccountLink.id, linkId), eq(bankAccountLink.userId, userId)))
      .get(),
    'bank_account_link_not_found',
  );
  // The bank declares which PSU headers it wants, and a set that cannot cover them is a call it
  // refuses: fail before spending quota on it (D-A). A list we could not read is not a refusal.
  const required = await requiredPsuHeaders(db, userId, link.connectionId, secret);
  if (required !== null && !coversPsuHeaders(required, psuHeaders))
    throw new AppError('bank_psu_headers_required', 422);

  const started = syncOneLink(db, userId, linkId, secret, new Date(), 'manual', psuHeaders);
  // The runtime keeps the fetch alive after a browser that reloads goes away; its failure is still
  // the response's to report to a client that stays.
  waitUntil?.(
    started.then(
      () => undefined,
      () => undefined,
    ),
  );
  const { outcome, stored, unconfirmed } = await started;
  return { id: linkId, firstSync: outcome, movements: stored, unconfirmed };
}
