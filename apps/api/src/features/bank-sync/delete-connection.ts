import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { found } from '../../shared/errors';
import { bankConnection } from './bank-connection.schema';
import { refuseGuest } from './refuse-guest';
import { revokeStoredSession } from './revoke-session';

/**
 * Removes a connection and its links. The session is revoked at the bank first, best effort: the
 * user asked for the rows gone, and an unreachable bank must not keep them. `revoked` says whether
 * the consent is gone at the bank too; a connection that never reached one has nothing left there.
 */
export async function deleteConnection(
  db: Db,
  userId: string,
  connectionId: string,
  secret: string | undefined,
): Promise<{ id: string; revoked: boolean }> {
  await refuseGuest(db, userId);
  const row = found(
    await db
      .select({ sessionId: bankConnection.sessionId })
      .from(bankConnection)
      .where(and(eq(bankConnection.id, connectionId), eq(bankConnection.userId, userId)))
      .get(),
    'bank_connection_not_found',
  );
  const revoked = row.sessionId ? await revokeStoredSession(db, userId, row.sessionId, secret) : true;
  // The links go with the connection: their foreign key cascades.
  await db.delete(bankConnection).where(and(eq(bankConnection.id, connectionId), eq(bankConnection.userId, userId)));
  return { id: connectionId, revoked };
}
