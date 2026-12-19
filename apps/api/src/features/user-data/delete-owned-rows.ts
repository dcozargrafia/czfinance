import { inArray, type SQLWrapper } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import {
  account,
  oauthAccessToken,
  oauthClient,
  oauthConsent,
  oauthRefreshToken,
  session,
  user,
  verification,
} from '../auth/auth.schema';
import { guestOwnedTables } from '../demo/move-guest-data';

// Auth-owned rows, children first: every table keys off `user_id` except `verification`, which
// stores the user id in `value` (a reset token).
const authOwnedRows = [
  [oauthAccessToken, oauthAccessToken.userId],
  [oauthRefreshToken, oauthRefreshToken.userId],
  [oauthConsent, oauthConsent.userId],
  [oauthClient, oauthClient.userId],
  [verification, verification.value],
  [session, session.userId],
  [account, account.userId],
] as const;

/** The auth tables whose rows `deleteOwnedRows` removes; `verification` keys off `value`. */
export const authOwnedTables = authOwnedRows.map(([table]) => table);

type UserIds = string | string[] | SQLWrapper;

/**
 * The batch statements that delete every row a set of users owns, in an order the `restrict`
 * foreign keys accept: guest-owned tables reversed (parents listed before children), then the auth
 * rows children first, then the user rows. One statement per table whatever the number of users,
 * and at most one bound parameter per id: the cron passes a subquery, an account delete passes an id.
 */
export function deleteOwnedRows(db: Db, userIds: UserIds): [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] {
  const ids = typeof userIds === 'string' ? [userIds] : userIds;
  // Two identical calls on purpose: inArray's overloads take an array or a subquery, not their union.
  const match = (column: AnySQLiteColumn) => (Array.isArray(ids) ? inArray(column, ids) : inArray(column, ids));

  const statements: BatchItem<'sqlite'>[] = [
    ...[...guestOwnedTables].reverse().map((table) => db.delete(table).where(match(table.userId))),
    ...authOwnedRows.map(([table, column]) => db.delete(table).where(match(column))),
    db.delete(user).where(match(user.id)),
  ];
  return statements as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]];
}
