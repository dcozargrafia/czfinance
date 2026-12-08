import { and, eq, gt, ne } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { log } from '../../shared/log'
import { bankAccountLink } from './bank-account-link.schema'
import { bankConnection } from './bank-connection.schema'
import { enableBanking, type ProviderSession } from './enable-banking-client'
import { readCredentials } from './read-credentials'
import { revokeStoredSession } from './revoke-session'

/** The state is single use, so an unfinished authorization is dead a quarter of an hour later. */
export const STATE_TTL_MS = 15 * 60 * 1000

export const bankCallbackQuery = z.object({
  code: z.string().optional(),
  state: z.string().optional(),
  error: z.string().optional(),
})

/** What the browser is told, and the only thing the URL carries: never provider or account text. */
export type CallbackResult = 'connected' | 'error'

/** The last four characters of an IBAN, spaces removed: null when the bank returned no IBAN. */
const ibanLast4 = (iban: string | null): string | null => (iban ? iban.replace(/\s/g, '').slice(-4) : null)

/**
 * Takes the single-use state out of the row that owns it, in the write itself. The state is gone
 * before any provider call, so a second callback carrying it finds nothing to claim. A state that is
 * unknown, expired, already used or another user's all take that same empty branch.
 */
async function claimState(db: Db, userId: string, state: string | undefined) {
  if (!state) return undefined
  const claimed = await db
    .update(bankConnection)
    .set({ authState: null })
    .where(
      and(
        eq(bankConnection.authState, state),
        eq(bankConnection.userId, userId),
        eq(bankConnection.status, 'pending'),
        gt(bankConnection.createdAt, new Date(Date.now() - STATE_TTL_MS)),
      ),
    )
    .returning({ id: bankConnection.id, aspspName: bankConnection.aspspName, aspspCountry: bankConnection.aspspCountry })
  return claimed[0]
}

/** Ends a connection whose authorization never became a consent: it can be retried, not waited for. */
const markFailed = (db: Db, id: string) =>
  db.update(bankConnection).set({ status: 'failed' }).where(eq(bankConnection.id, id))

/** Writes the accounts of a fresh session, keeping the product mapping of an account seen before. */
async function upsertLinks(db: Db, userId: string, connectionId: string, session: ProviderSession) {
  for (const account of session.accounts ?? []) {
    const hash = account.identification_hash
    const currency = account.currency
    // Without its stable identity or its currency an account cannot be linked or synced.
    if (!hash || !currency) continue
    const values = {
      connectionId,
      ebAccountUid: account.uid,
      displayName: account.name ?? null,
      currency,
      ibanLast4: ibanLast4(account.account_id?.iban ?? null),
    }
    // The identity is the hash, not the session's uid: a reconnect updates the handle and keeps
    // the product the user chose.
    await db
      .insert(bankAccountLink)
      .values({ userId, identificationHash: hash, ...values })
      .onConflictDoUpdate({
        target: [bankAccountLink.userId, bankAccountLink.identificationHash],
        set: values,
      })
  }
}

/**
 * Finishes a bank authorization and always answers with a result the browser can act on: a missing
 * secret, an unreadable key, a provider failure or a failed write are all the error result, logged
 * with a fixed event name and never with a key, a token or provider text.
 */
export async function completeConnection(
  db: Db,
  userId: string,
  query: z.infer<typeof bankCallbackQuery>,
  secret: string | undefined,
): Promise<CallbackResult> {
  const pending = await claimState(db, userId, query.state?.trim())
  if (!pending) return 'error'

  const code = query.code?.trim()
  if (query.error !== undefined || !code) {
    // The bank refused or the user denied it: no consent was given, and this one can be retried.
    await markFailed(db, pending.id)
    return 'error'
  }

  try {
    const bank = enableBanking(await readCredentials(db, userId, secret))
    const session = await bank.createSession(code)
    const validUntil = session.access?.valid_until ? new Date(session.access.valid_until) : null
    await db
      .update(bankConnection)
      .set({ sessionId: session.session_id, validUntil, status: 'active' })
      .where(eq(bankConnection.id, pending.id))

    // Spain allows one live authentication per bank, so a new consent replaces the previous session
    // instead of leaving it to expire at the bank.
    const previous = await db
      .select({ id: bankConnection.id, sessionId: bankConnection.sessionId })
      .from(bankConnection)
      .where(
        and(
          eq(bankConnection.userId, userId),
          eq(bankConnection.aspspName, pending.aspspName),
          eq(bankConnection.aspspCountry, pending.aspspCountry),
          eq(bankConnection.status, 'active'),
          ne(bankConnection.id, pending.id),
        ),
      )
    for (const other of previous) {
      if (other.sessionId) await revokeStoredSession(db, userId, other.sessionId, secret)
      await db.update(bankConnection).set({ status: 'expired' }).where(eq(bankConnection.id, other.id))
    }

    await upsertLinks(db, userId, pending.id, session)
    return 'connected'
  } catch {
    // The client and readCredentials already logged what failed, with the provider's status code
    // and error name only; this event only says the browser lost the flow.
    log.error('bank_sync.callback_failed')
    await markFailed(db, pending.id)
    return 'error'
  }
}
