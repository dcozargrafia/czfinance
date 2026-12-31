import { and, desc, eq, exists, gt, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { log } from '../../shared/log';
import { user } from '../auth/auth.schema';
import { notBanned } from '../auth/not-banned';
import { bankAccountLink } from './bank-account-link.schema';
import { bankConnection } from './bank-connection.schema';
import { bankCredential } from './bank-credential.schema';
import { enableBanking } from './enable-banking-client';
import { unsealCredentials } from './read-credentials';
import { fetchLinkMovements, type LinkFetch, storeMovements, type SyncTarget } from './sync-link';

export type SyncSummary = {
  /** The accounts that answered: a link whose fetch failed is not one of them. */
  links: number;
  /** The movements those fetches returned, before the unique key drops the ones already stored. */
  movements: number;
  /** The movements new to the inbox. */
  stored: number;
  /** The accounts whose fetch failed, each logged on its own. */
  failures: number;
  /** The provider pages every fetch took. */
  pages: number;
};

const empty = { links: 0, movements: 0, stored: 0, unconfirmed: 0, failures: 0, pages: 0 };

/**
 * The accounts of the user a sync may fetch (S4, S9): mapped to a product, on a live consent, and on
 * the newest active consent of their bank. A reconnect that failed to retire the previous consent
 * leaves two active rows (T2.1 R3-002), and fetching both would read the same movements twice.
 */
function linkTargets(db: Db, userId: string, now: Date, linkId?: string) {
  const newest = alias(bankConnection, 'newest_connection');
  const newestActive = db
    .select({ id: newest.id })
    .from(newest)
    .where(
      and(
        eq(newest.userId, bankConnection.userId),
        eq(newest.aspspName, bankConnection.aspspName),
        eq(newest.aspspCountry, bankConnection.aspspCountry),
        eq(newest.status, 'active'),
      ),
    )
    .orderBy(desc(newest.createdAt), desc(newest.id))
    .limit(1);

  // The credential comes with the links: unsealing it is the only other thing a sync needs, and
  // one row per user keeps the step at one query instead of two (D1's budget).
  return db
    .select({
      linkId: bankAccountLink.id,
      ebAccountUid: bankAccountLink.ebAccountUid,
      currency: bankAccountLink.currency,
      syncedThrough: bankAccountLink.syncedThrough,
      appId: bankCredential.appId,
      keyCiphertext: bankCredential.keyCiphertext,
      keyIv: bankCredential.keyIv,
    })
    .from(bankAccountLink)
    .innerJoin(
      bankConnection,
      and(eq(bankConnection.id, bankAccountLink.connectionId), eq(bankConnection.userId, bankAccountLink.userId)),
    )
    .innerJoin(bankCredential, eq(bankCredential.userId, bankAccountLink.userId))
    .where(
      and(
        eq(bankAccountLink.userId, userId),
        isNotNull(bankAccountLink.productId),
        eq(bankConnection.status, 'active'),
        // A consent past its validity is not a consent: the sync waits for the user to reconnect.
        or(isNull(bankConnection.validUntil), gt(bankConnection.validUntil, now)),
        inArray(bankConnection.id, newestActive),
        linkId === undefined ? undefined : eq(bankAccountLink.id, linkId),
      ),
    )
    .orderBy(bankAccountLink.id);
}

export type SyncTrigger = 'mapping' | 'manual';

/**
 * Syncs the user's linked accounts (S9): one provider fetch per account, and two statements for all
 * of them, whichever accounts and movements they brought. A link that fails at the provider is
 * logged and the next one still runs, so one unreachable bank never costs the others their day.
 *
 * A sync of one named link is a request the user is waiting on instead, so its failure leaves as an
 * error they can read; `psuHeaders` only exists on those, and the cron never passes any.
 */
async function run(
  db: Db,
  userId: string,
  secret: string | undefined,
  now: Date,
  linkId?: string,
  psuHeaders?: Record<string, string>,
) {
  const rows = await linkTargets(db, userId, now, linkId);
  if (rows.length === 0) return empty;

  const { appId, keyCiphertext, keyIv } = rows[0]!;
  const api = enableBanking(await unsealCredentials({ appId, keyCiphertext, keyIv }, userId, secret));
  const targets: SyncTarget[] = rows.map(({ linkId, ebAccountUid, currency, syncedThrough }) => ({
    linkId,
    ebAccountUid,
    currency,
    syncedThrough,
  }));
  const day = todayIn('UTC', now);
  const fetches: LinkFetch[] = [];
  let failures = 0;
  for (const target of targets) {
    try {
      fetches.push(await fetchLinkMovements(api, target, day, psuHeaders));
    } catch (error) {
      failures += 1;
      log.error('bank_sync.link_failed', { job: 'bank_sync', linkId: target.linkId, error });
      if (linkId !== undefined) throw error;
    }
  }

  const skipped = fetches.reduce(
    (total, fetch) => ({
      notBooked: total.notBooked + fetch.skipped.notBooked,
      withoutId: total.withoutId + fetch.skipped.withoutId,
      otherCurrency: total.otherCurrency + fetch.skipped.otherCurrency,
      unusable: total.unusable + fetch.skipped.unusable,
    }),
    { notBooked: 0, withoutId: 0, otherCurrency: 0, unusable: 0 },
  );
  // A movement the sync could not identify or read is not silent: it never reaches the inbox, so
  // the count is the only trace it leaves.
  if (Object.values(skipped).some((count) => count > 0))
    log.error('bank_sync.rows_skipped', { job: 'bank_sync', userId, ...skipped });

  const stored = await storeMovements(db, userId, fetches);
  return {
    links: fetches.length,
    movements: fetches.reduce((total, fetch) => total + fetch.movements.length, 0),
    stored,
    // A booked movement with no id yet is one the bank has not finished: Santander gives today's its
    // id overnight, and the next sync's overlap brings it. The user is told it is on its way.
    unconfirmed: skipped.withoutId,
    failures,
    pages: fetches.reduce((total, fetch) => total + fetch.pages, 0),
  };
}

/** The daily sync of one user's linked accounts, from the scheduled run. */
export async function syncBankAccounts(
  db: Db,
  userId: string,
  secret: string | undefined,
  now = new Date(),
): Promise<SyncSummary> {
  const { links, movements, stored, failures, pages } = await run(db, userId, secret, now);
  return { links, movements, stored, failures, pages };
}

/**
 * One account fetched on its own, with the pair of events that makes a fetch the runtime cut
 * visible: a `started` with no `finished` is a fetch that never ended, the one case no later line
 * can report. `trigger` says which path asked, so the timeline tells the button from the mapping.
 * `psuHeaders` tells the bank a person is behind the call; the mapping and the button build them,
 * the cron has none.
 */
export async function syncOneLink(
  db: Db,
  userId: string,
  linkId: string,
  secret: string | undefined,
  now: Date,
  trigger: SyncTrigger,
  psuHeaders?: Record<string, string>,
): Promise<{ outcome: 'done' | 'failed'; stored: number; unconfirmed: number }> {
  const startedAt = Date.now();
  let outcome: 'done' | 'failed' = 'failed';
  let links = 0;
  let movements = 0;
  let stored = 0;
  let unconfirmed = 0;
  log.info('bank_sync.first_fetch_started', { job: 'bank_sync', linkId, trigger });
  try {
    const result = await run(db, userId, secret, now, linkId, psuHeaders);
    links = result.links;
    movements = result.movements;
    stored = result.stored;
    unconfirmed = result.unconfirmed;
    // A link with no target left (no consent, no readable key) is as unfinished as a failed fetch.
    outcome = links === 1 && result.failures === 0 ? 'done' : 'failed';
    return { outcome, stored, unconfirmed };
  } finally {
    // Also on the way out of a failure: the event pair stays closed whatever the caller reports.
    log.info('bank_sync.first_fetch_finished', {
      job: 'bank_sync',
      linkId,
      trigger,
      outcome,
      links,
      movements,
      stored,
      unconfirmed,
      elapsedMs: Date.now() - startedAt,
    });
  }
}

/**
 * The first fetch of an account the user just mapped: 90 days, in the mapping request and with the
 * user present, never in the cron (design "Link accounts").
 */
export async function syncMappedLink(
  db: Db,
  userId: string,
  linkId: string,
  secret: string | undefined,
  now = new Date(),
  psuHeaders?: Record<string, string>,
): Promise<'done' | 'failed'> {
  const { outcome } = await syncOneLink(db, userId, linkId, secret, now, 'mapping', psuHeaders);
  return outcome;
}

/**
 * Whose turn it is today: a user with a mapped account on a live consent, rotated daily like the
 * bill reminders so a cohort smaller than the user list still reaches everyone. One read, whatever
 * the cohort returns.
 */
export async function bankSyncCohort(db: Db, { day, size, now }: { day: number; size: number; now: Date }) {
  if (size < 1) return [];
  const count = sql`count(*) over ()`;
  const position = sql`row_number() over (order by ${bankCredential.userId}) - 1`;

  return db
    .select({ userId: bankCredential.userId })
    .from(bankCredential)
    .innerJoin(user, eq(user.id, bankCredential.userId))
    .where(
      and(
        notBanned(now),
        exists(
          db
            .select({ id: bankAccountLink.id })
            .from(bankAccountLink)
            .innerJoin(
              bankConnection,
              and(
                eq(bankConnection.id, bankAccountLink.connectionId),
                eq(bankConnection.userId, bankAccountLink.userId),
              ),
            )
            .where(
              and(
                eq(bankAccountLink.userId, bankCredential.userId),
                isNotNull(bankAccountLink.productId),
                eq(bankConnection.status, 'active'),
                or(isNull(bankConnection.validUntil), gt(bankConnection.validUntil, now)),
              ),
            ),
        ),
      ),
    )
    .orderBy(sql`((${position}) - ${day * size} % ${count} + ${count}) % ${count}`)
    .limit(size);
}
