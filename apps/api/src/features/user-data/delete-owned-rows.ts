import { eq, inArray, type SQLWrapper } from 'drizzle-orm';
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
import { bankCredential } from '../bank-sync/bank-credential.schema';
import { guestOwnedTables } from '../demo/move-guest-data';
import { pushSubscription } from '../push/push-subscription.schema';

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

/** What starting over leaves in place (#135), each with its reason. */
export const keptOnStartOver = [
  // The user's own Enable Banking key: it is how they connect a bank, not data a bank sent.
  bankCredential,
  // It identifies a browser, not the ledger. A browser remembers that it saved its subscription and
  // does not save it again, so without the row every other device would go silent unnoticed.
  pushSubscription,
  // The login, the open sessions and the authorized MCP clients.
  ...authOwnedTables,
];

const kept = new Set<unknown>(keptOnStartOver);

/** The tables starting over empties: every data table not listed as kept, so a new one is emptied. */
export const startOverTables = guestOwnedTables.filter((table) => !kept.has(table));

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

/** The batch statements that empty one user's data and keep the account, in the same safe order. */
export function deleteStartOverRows(db: Db, userId: string): [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]] {
  const statements = [...startOverTables].reverse().map((table) => db.delete(table).where(eq(table.userId, userId)));
  return statements as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]];
}
