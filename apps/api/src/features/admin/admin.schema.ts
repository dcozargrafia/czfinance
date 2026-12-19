import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { user } from '../auth/auth.schema.ts';

export const INSTANCE_SETTINGS_ID = 'default';

export const instanceSettings = sqliteTable('instance_settings', {
  id: text('id').primaryKey(),
  registrationMode: text('registration_mode').notNull().default('open'),
  demoEnabled: integer('demo_enabled', { mode: 'boolean' }).notNull().default(true),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
});

export const invite = sqliteTable(
  'invite',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    label: text('label'),
    invitedEmail: text('invited_email'),
    maxUses: integer('max_uses'),
    usesCount: integer('uses_count').notNull().default(0),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
  },
  (table) => [index('invite_created_by_idx').on(table.createdBy)],
);
