import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { createdAt, id } from '../../shared/schema-columns';

export const COUNTERPARTY_KINDS = ['person', 'business'] as const;

/**
 * Retired: contacts left the app (#130), and nothing writes this table or the `counterparty_id`
 * columns that point at it. They stay one release, so a rollback finds the schema it expects, and in
 * this file, because `db:generate` drops what the schema does not declare. What a user stored is
 * still theirs: the export, starting over and deleting the account keep covering it.
 *
 * Dropping them rebuilds `transaction` and `recurring_expense`, and D1 ignores `foreign_keys=OFF` in
 * a migration: the generated SQL empties every `ON DELETE set null` link into those tables.
 */
export const counterparty = sqliteTable(
  'counterparty',
  {
    id: id(),
    userId: ownerId(),
    name: text('name').notNull(),
    kind: text('kind', { enum: COUNTERPARTY_KINDS }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [index('counterparty_user_name_idx').on(table.userId, table.name)],
);
