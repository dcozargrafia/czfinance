import { and, eq, isNotNull, ne, not, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import { sideTaken } from '../transfers/bank-lines';
import { TRANSFER_WINDOW_DAYS } from '../transfers/transfer-match';
import { transfer } from '../transfers/transfer.schema';
import { bankAccountLink } from './bank-account-link.schema';
import { bankConnection } from './bank-connection.schema';
import { bankSyncRow } from './bank-sync-row.schema';

/**
 * The one statement behind S3: every waiting row joined to the booked row that completes it — an
 * accepted row on ANOTHER account, of the opposite type, for the same amount and in the same currency,
 * a few days apart, carrying the transfer it became. Its callers add the `where` they need, so the verdict the inbox
 * offers and the guard that marks the row are read from the same rule.
 */
function absorbedLegQuery(db: Db, userId: string) {
  const leg = alias(bankSyncRow, 'leg');
  const ownLink = alias(bankAccountLink, 'own_link');
  const legLink = alias(bankAccountLink, 'leg_link');
  return {
    leg,
    query: db
      .select({ rowId: bankSyncRow.id, transferId: leg.transferId, bank: bankConnection.aspspName })
      .from(bankSyncRow)
      .innerJoin(ownLink, and(eq(ownLink.id, bankSyncRow.linkId), eq(ownLink.userId, bankSyncRow.userId)))
      .innerJoin(
        leg,
        and(
          eq(leg.userId, userId),
          eq(leg.status, 'accepted'),
          isNotNull(leg.transferId),
          ne(leg.id, bankSyncRow.id),
          ne(leg.linkId, bankSyncRow.linkId),
          ne(leg.type, bankSyncRow.type),
          eq(leg.amountCents, bankSyncRow.amountCents),
          // The same amount every month is another transfer, not the late half of an old one.
          sql`abs(julianday(${leg.bookedOn}) - julianday(${bankSyncRow.bookedOn})) <= ${TRANSFER_WINDOW_DAYS}`,
        ),
      )
      // The row's own account has to be the side it completes, and a side takes one line of the bank: with
      // it there, another charge is another movement (#242).
      .innerJoin(
        transfer,
        and(
          eq(transfer.id, leg.transferId),
          eq(transfer.userId, leg.userId),
          sql`${ownLink.productId} = case ${bankSyncRow.type} when 'expense' then ${transfer.fromProductId} else ${transfer.toProductId} end`,
          not(sideTaken(sql`case ${bankSyncRow.type} when 'expense' then 'from' else 'to' end`)),
        ),
      )
      .innerJoin(
        legLink,
        and(eq(legLink.id, leg.linkId), eq(legLink.userId, leg.userId), eq(legLink.currency, ownLink.currency)),
      )
      .innerJoin(
        bankConnection,
        and(eq(bankConnection.id, legLink.connectionId), eq(bankConnection.userId, legLink.userId)),
      ),
  };
}

/** The transfer each waiting row completes, by row: a row with no entry has no other leg booked yet. */
export async function absorbedLegs(db: Db, userId: string) {
  const { query } = absorbedLegQuery(db, userId);
  const rows = await query.where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending')));
  const absorbedInto = new Map<string, { transferId: string; bank: string }>();
  for (const row of rows) {
    if (row.transferId) absorbedInto.set(row.rowId, { transferId: row.transferId, bank: row.bank });
  }
  return absorbedInto;
}

/**
 * The waiting row and the one transfer it completes, or nothing.
 *
 * The accept asks it before marking the row, and again inside its own guarded statement: the leg it
 * matched may be booked away or undone in between, and then the row has to keep waiting.
 */
export function absorbedLegMatch(db: Db, userId: string, rowId: string, transferId: string) {
  const { leg, query } = absorbedLegQuery(db, userId);
  return query.where(
    and(
      eq(bankSyncRow.id, rowId),
      eq(bankSyncRow.userId, userId),
      eq(bankSyncRow.status, 'pending'),
      eq(leg.transferId, transferId),
    ),
  );
}
