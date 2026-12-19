import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { createdAt, id, timestamp } from '../../shared/schema-columns';

export const CONNECTION_STATUSES = ['pending', 'active', 'expired', 'failed'] as const;

/**
 * One bank the user connected through their own Enable Banking application. `authState` lives only
 * between the auth request and the callback; `sessionId` is the provider's handle and no query
 * selects it into a response.
 */
export const bankConnection = sqliteTable(
  'bank_connection',
  {
    id: id(),
    userId: ownerId(),
    aspspName: text('aspsp_name').notNull(),
    aspspCountry: text('aspsp_country').notNull(),
    sessionId: text('session_id'),
    /** When the bank's consent ends; the design's reminder compares against it. */
    validUntil: timestamp('valid_until'),
    /** `failed` is an authorization that never became a consent; `expired` is a consent that ran out. */
    status: text('status', { enum: CONNECTION_STATUSES }).notNull(),
    /** The single-use `state` of an unfinished connection. */
    authState: text('auth_state'),
    /**
     * The `valid_until` already announced, so one expiry is reminded once: the reminder compares it
     * with `validUntil` instead of a boolean, so a reconnect's new consent is announced again.
     */
    remindedFor: timestamp('reminded_for'),
    createdAt: createdAt(),
  },
  (table) => [
    index('bank_connection_user_status_idx').on(table.userId, table.status),
    // A state is looked up on its own so an unknown one and another user's one are the same answer.
    index('bank_connection_auth_state_idx').on(table.authState),
  ],
);
