import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { bankConnection } from './bank-connection.schema';
import { bankCredential } from './bank-credential.schema';
import type { CredentialsStatus } from './get-credentials';
import { revokeStoredSession } from './revoke-session';
import { bankSyncSecret } from './save-credentials';

/** The status after removing it, and what the user must hear about consents left at a bank. */
export type DeletedCredentials = CredentialsStatus & {
  /** Whether every stored consent is gone at the bank too. */
  revoked: boolean;
  /** The latest expiry among the consents that stayed live, so the user knows until when. */
  validUntil: string | null;
};

/**
 * Removes the user's credential and the consents it carried (S2, design "Security" delete): every
 * stored session is revoked at the bank best effort, then the connections, their links and the
 * staged movements go. Booked movements stay: they are the user's ledger. A consent that could not
 * be revoked is still live at the bank, so the answer says so and until when.
 */
export async function deleteCredentials(
  db: Db,
  userId: string,
  secret: string | undefined,
): Promise<DeletedCredentials> {
  const connections = await db
    .select({ sessionId: bankConnection.sessionId, validUntil: bankConnection.validUntil })
    .from(bankConnection)
    .where(eq(bankConnection.userId, userId));

  let revoked = true;
  const stayed: Date[] = [];
  for (const { sessionId, validUntil } of connections) {
    // A connection that never reached a bank has nothing to revoke.
    if (!sessionId) continue;
    if (await revokeStoredSession(db, userId, sessionId, secret)) continue;
    revoked = false;
    if (validUntil) stayed.push(validUntil);
  }

  // The links and the staged rows go with the connection: their foreign keys cascade.
  await db.delete(bankConnection).where(eq(bankConnection.userId, userId));
  await db.delete(bankCredential).where(eq(bankCredential.userId, userId));

  const latest = stayed.sort((left, right) => right.getTime() - left.getTime())[0];
  return {
    enabled: bankSyncSecret(secret) !== null,
    configured: false,
    appId: null,
    revoked,
    validUntil: latest?.toISOString() ?? null,
  };
}
