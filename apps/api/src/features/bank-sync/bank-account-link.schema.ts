import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { product } from '../accounts/account.schema';
import { bankConnection } from './bank-connection.schema';
import { id } from '../../shared/schema-columns';

/**
 * One bank account of a connection, mapped to a product or left unmapped.
 *
 * `identificationHash` is the provider's stable identity: it survives a reconnect while
 * `ebAccountUid` (per session) changes, so a reconnect keeps the product mapping. The account name
 * is not usable as identity (Santander returns the holder's name), hence the IBAN's last 4.
 * `syncedThrough` is the last booked day fetched; the sync step owns writing it.
 */
export const bankAccountLink = sqliteTable(
  'bank_account_link',
  {
    id: id(),
    userId: ownerId(),
    connectionId: text('connection_id')
      .notNull()
      .references(() => bankConnection.id, { onDelete: 'cascade' }),
    identificationHash: text('identification_hash').notNull(),
    ebAccountUid: text('eb_account_uid').notNull(),
    displayName: text('display_name'),
    currency: text('currency').notNull(),
    ibanLast4: text('iban_last4'),
    /** Null means the account is not linked to any product, and is never fetched. */
    productId: text('product_id').references(() => product.id, { onDelete: 'set null' }),
    syncedThrough: text('synced_through'),
  },
  (table) => [
    uniqueIndex('bank_account_link_identity_idx').on(table.userId, table.identificationHash),
    index('bank_account_link_connection_idx').on(table.connectionId),
  ],
);
