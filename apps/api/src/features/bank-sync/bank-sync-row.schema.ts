import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { transaction, TRANSACTION_TYPES } from '../transactions/transaction.schema';
import { transfer } from '../transfers/transfer.schema';
import { bankAccountLink } from './bank-account-link.schema';
import { cents, createdAt, id } from '../../shared/schema-columns';

export const SYNC_ROW_STATUSES = ['pending', 'accepted', 'dismissed'] as const;

/**
 * One movement a fetch found, waiting in the review inbox: nothing is booked until the user accepts
 * it (S5). The unique key is what the sync leans on: a re-fetched movement keeps the row it already
 * has, so a second fetch never duplicates one, and a dismissed movement is never offered again.
 */
export const bankSyncRow = sqliteTable(
  'bank_sync_row',
  {
    id: id(),
    userId: ownerId(),
    linkId: text('link_id')
      .notNull()
      .references(() => bankAccountLink.id, { onDelete: 'cascade' }),
    /** The bank's own movement id: `entry_reference`, else `transaction_id` (S8). */
    externalId: text('external_id').notNull(),
    type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
    /** Always positive; `type` carries the sign. */
    amountCents: cents('amount_cents').notNull(),
    /** The day the bank books it, YYYY-MM-DD. */
    bookedOn: text('booked_on').notNull(),
    // Cut to a movement's title. Rows already stored are recognised by it, so it stays cut.
    title: text('title'),
    // The whole text when `title` cuts it, null otherwise. Only shown: no rule compares it.
    statementFullText: text('statement_full_text'),
    description: text('description'),
    /** `pending` waits in the inbox, `accepted` was booked, `dismissed` was left out on purpose. */
    status: text('status', { enum: SYNC_ROW_STATUSES }).notNull(),
    /** The movement this row was booked as, once accepted; deleting it leaves the row unbooked. */
    transactionId: text('transaction_id').references(() => transaction.id, { onDelete: 'set null' }),
    /** The other half of a suggested transfer between own accounts (D3). */
    pairRowId: text('pair_row_id').references((): AnySQLiteColumn => bankSyncRow.id, { onDelete: 'set null' }),
    /**
     * The transfer this row became, when it was converted on its own with the other side picked by
     * hand (S1a). Deleting the transfer leaves the row accepted but unlinked; kept so a leg that
     * arrives later can be absorbed into the transfer that already holds this one (S3).
     */
    transferId: text('transfer_id').references(() => transfer.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex('bank_sync_row_movement_idx').on(table.userId, table.linkId, table.externalId)],
);
