import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db';
import { bankAccountLink } from '../bank-sync/bank-account-link.schema';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema';
import { convertedCharges } from '../transactions/converted-charges';
import { transaction } from '../transactions/transaction.schema';

/**
 * The inbox rows with a bank id, as `charge_row`. Read through the links so each charge seeks the row's
 * unique key; `cross join` keeps SQLite in that order instead of scanning the user's whole inbox.
 */
const inboxRows = (userId: string, externalId: SQL) => sql`
  ${bankAccountLink} as charge_link
  cross join ${bankSyncRow} as charge_row
    on charge_link.user_id = ${userId}
    and charge_row.user_id = charge_link.user_id
    and charge_row.link_id = charge_link.id
    and charge_row.external_id = ${externalId}`;

/** Booked as nothing and not left out on purpose: what a charge is while a converted transfer holds it. */
const isUnbooked = sql`(charge_row.transaction_id is null and charge_row.transfer_id is null and charge_row.status <> 'dismissed')`;

/**
 * Whether the ledger has the charge of a converted transfer somewhere else as well: as a movement, as a
 * transfer the inbox booked, or inside a second converted one. Such a charge is neither sent back nor
 * restored when its transfer goes, or the same money would count twice (#191).
 */
export const isRecordedElsewhere = (userId: string, externalId: SQL) => sql`(
  exists (select 1 from ${transaction} as twin where twin.user_id = ${userId} and twin.external_id = ${externalId})
  or exists (select 1 from ${inboxRows(userId, externalId)} where charge_row.transfer_id is not null)
  or ${externalId} in (
    select external_id from ${convertedCharges(userId)} group by external_id having count(*) > 1
  )
)`;

const heldId = sql`held.external_id`;

/** The inbox rows that wait again when the transfer goes. True only while it exists, so it runs before the delete. */
export const returningRowIds = (userId: string, transferId: string) => sql`(
  select charge_row.id
  from ${convertedCharges(userId)} as held cross join ${inboxRows(userId, heldId)}
  where held.transfer_id = ${transferId} and ${isUnbooked} and not ${isRecordedElsewhere(userId, heldId)}
)`;

/** How many bank charges go back to the inbox if the transfer is deleted, and how many have lost their bank. */
export type BankCharges = { inbox: number; lost: number };

/** The bank charges of a page of transfers, by transfer id: one without any has no entry. */
export async function bankChargesOf(db: Db, userId: string, transferIds: string[]) {
  const charges = await db.all<{ transferId: string; returns: number; known: number }>(sql`
    select
      held.transfer_id as transferId,
      exists (select 1 from ${inboxRows(userId, heldId)} where ${isUnbooked}) as returns,
      exists (select 1 from ${inboxRows(userId, heldId)}) as known
    from ${convertedCharges(userId)} as held
    where held.transfer_id in (select value from json_each(${JSON.stringify(transferIds)}))
      and not ${isRecordedElsewhere(userId, heldId)}
  `);
  const byTransfer = new Map<string, BankCharges>();
  for (const { transferId, returns, known } of charges) {
    const total = byTransfer.get(transferId) ?? { inbox: 0, lost: 0 };
    if (returns) total.inbox += 1;
    // The inbox rows go with the bank's connection, so an id without a row is a bank that left.
    else if (!known) total.lost += 1;
    byTransfer.set(transferId, total);
  }
  return byTransfer;
}
