import { sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { log } from '../../shared/log';
import { shiftDay } from '../calendar/calendar-days';
import { bookedCharges, convertedCharges } from '../transactions/held-charges';
import { bankAccountLink } from './bank-account-link.schema';
import { mapMovements, type SkippedMovements, type SyncMovement } from './bank-movement';
import { bankSyncRow } from './bank-sync-row.schema';
import type { BankProvider } from './enable-banking-client';

/** The provider returns about 25 movements a page; 90 days of the busiest account took 12. */
export const MAX_PAGES = 20;
/** A freshly mapped account opens with its last 90 days, fetched in the mapping request itself. */
export const FIRST_FETCH_DAYS = 90;
/** Every sync re-reads the last five days: a bank can book or amend a movement after the fact. */
export const OVERLAP_DAYS = 5;

/** The account a sync fetches, and the day its window stands at. */
export type SyncTarget = {
  linkId: string;
  ebAccountUid: string;
  currency: string;
  syncedThrough: string | null;
};

export type LinkFetch = {
  linkId: string;
  movements: SyncMovement[];
  skipped: SkippedMovements;
  /** The newest booked day this fetch saw, skipped rows included. */
  bookedThrough: string | null;
  /** The pages the provider answered with, at most `MAX_PAGES`. */
  pages: number;
};

/** The first day to ask for: the last booked day minus the overlap, or the first 90 days. */
export const dateFrom = (syncedThrough: string | null, today: string) =>
  syncedThrough ? shiftDay(syncedThrough, -OVERLAP_DAYS) : shiftDay(today, -FIRST_FETCH_DAYS);

/**
 * Every movement one link's window returns, following the provider's `continuation_key` up to
 * `MAX_PAGES`. The cap bounds a runaway page chain (and the subrequests of one invocation); a link
 * that hits it logs the event, so a bank that suddenly returns more is visible instead of silent.
 *
 * `psuHeaders` goes with every page: the pages of one fetch are one consultation, but a bank that
 * declares PSU headers wants them on each call it receives.
 */
export async function fetchLinkMovements(
  api: BankProvider,
  link: SyncTarget,
  today: string,
  psuHeaders?: Record<string, string>,
): Promise<LinkFetch> {
  const movements: SyncMovement[] = [];
  const skipped: SkippedMovements = { notBooked: 0, withoutId: 0, otherCurrency: 0, unusable: 0 };
  let bookedThrough: string | null = null;
  let continuationKey: string | undefined;
  const from = dateFrom(link.syncedThrough, today);

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const answer = await api.transactions(link.ebAccountUid, { dateFrom: from, continuationKey }, psuHeaders);
    const mapped = mapMovements(answer.transactions ?? [], link.currency);
    movements.push(...mapped.movements);
    for (const reason of Object.keys(skipped) as (keyof SkippedMovements)[]) skipped[reason] += mapped.skipped[reason];
    if (mapped.bookedThrough && (!bookedThrough || mapped.bookedThrough > bookedThrough))
      bookedThrough = mapped.bookedThrough;
    continuationKey = answer.continuation_key ?? undefined;
    if (!continuationKey) return { linkId: link.linkId, movements, skipped, bookedThrough, pages: page };
  }
  // The pages after the cap are not fetched, and the window still moves to the newest day seen: the
  // inbox gets the newest rows and the event is the trace of the older ones this fetch cut. The cap
  // only bites on a first 90-day fetch (12 pages was the busiest account); a daily window is 1 or 2.
  log.error('bank_sync.page_cap', { job: 'bank_sync', linkId: link.linkId, pages: MAX_PAGES });
  return { linkId: link.linkId, movements, skipped, bookedThrough, pages: MAX_PAGES };
}

/**
 * Writes what the fetches found, in two statements whatever the number of movements and links: the
 * insert keeps the row a re-fetch already stored (`or ignore` is the unique key doing its job, so a
 * dismissed movement is never offered again), and the update moves each link's window. Both bind one
 * JSON array, the shape `check-due-bills.ts` uses, because D1 allows 100 bound parameters per
 * statement and a 90-day fetch has hundreds of rows.
 *
 * A charge that a transfer already holds is stored as accepted, never offered: a bank connected again
 * brings it back without the row that remembered it, and booking it would count the money twice (#191).
 * One the inbox booked straight as a transfer points at that transfer again, so Undo works as before
 * (#220). It is stored rather than skipped because deleting that transfer sends its row back
 * to the inbox, and a later sync may no longer reach the day of the charge.
 *
 * Returns how many rows the insert left waiting: the movements that are new to the inbox, which is what
 * a user who pressed the button wants to hear, not what the bank sent again.
 */
export async function storeMovements(db: Db, userId: string, fetches: LinkFetch[]): Promise<number> {
  const rows = fetches.flatMap((fetch) =>
    fetch.movements.map((movement) => ({ id: crypto.randomUUID(), linkId: fetch.linkId, ...movement })),
  );
  const windows = fetches.flatMap((fetch) => (fetch.bookedThrough ? [[fetch.linkId, fetch.bookedThrough]] : []));
  let stored = 0;

  if (rows.length) {
    const inserted = await db.all<{ status: string }>(sql`
      insert or ignore into ${bankSyncRow}
        (id, user_id, link_id, external_id, type, amount_cents, booked_on, title, statement_full_text, description, status, transfer_id)
      select
        entry.value ->> 'id',
        ${userId},
        entry.value ->> 'linkId',
        entry.value ->> 'externalId',
        entry.value ->> 'type',
        entry.value ->> 'amountCents',
        entry.value ->> 'bookedOn',
        entry.value ->> 'title',
        entry.value ->> 'statementFullText',
        entry.value ->> 'description',
        case when booked.transfer_id is not null
            or entry.value ->> 'externalId' in (select external_id from ${convertedCharges(userId)})
          then 'accepted' else 'pending' end,
        booked.transfer_id
      from json_each(${JSON.stringify(rows)}) as entry
      left join (
        select external_id, min(transfer_id) as transfer_id from ${bookedCharges(userId)} group by external_id
      ) as booked on booked.external_id = entry.value ->> 'externalId'
      returning status
    `);
    stored = inserted.filter((row) => row.status === 'pending').length;
  }
  if (windows.length) {
    await db.run(sql`
      update ${bankAccountLink}
      set ${sql.identifier(bankAccountLink.syncedThrough.name)} = entry.value ->> 1
      from json_each(${JSON.stringify(windows)}) as entry
      where ${bankAccountLink.id} = (entry.value ->> 0) and ${bankAccountLink.userId} = ${userId}
    `);
  }
  return stored;
}
