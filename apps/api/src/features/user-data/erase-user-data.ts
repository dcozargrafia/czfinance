import { eq } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '../../db';
import { log } from '../../shared/log';
import { bankConnection } from '../bank-sync/bank-connection.schema';
import { revokeStoredSession } from '../bank-sync/revoke-session';
import type { DocumentBucket } from '../documents/document-bucket';
import { document } from '../documents/document.schema';

/** R2 deletes at most 1000 keys per call. */
const R2_DELETE_CHUNK = 1000;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type EraseDeps = {
  documents: DocumentBucket<string | string[]>;
  bankSecret: string | undefined;
};

/**
 * Erases a user's data in the one order that works: the bank consents are revoked best effort, the
 * caller's statements run as one atomic batch, and the R2 objects are deleted best effort. The
 * caller decides which rows go; nothing here checks who is asking.
 */
export async function eraseUserData(
  db: Db,
  userId: string,
  statements: [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]],
  deps: EraseDeps,
) {
  // The batch removes the connections, and may remove the credentials, that the revoke needs, so
  // each live consent is revoked first.
  const connections = await db
    .select({ sessionId: bankConnection.sessionId })
    .from(bankConnection)
    .where(eq(bankConnection.userId, userId));
  for (const { sessionId } of connections) {
    if (!sessionId) continue;
    try {
      await revokeStoredSession(db, userId, sessionId, deps.bankSecret);
    } catch (error) {
      // Best effort: a revoke that throws outside its own guard must not keep the data alive.
      log.error('bank_sync.session_revoke_failed', { error });
    }
  }

  // Read the keys before the batch removes their rows, so R2 can be cleaned after the commit.
  const r2Keys = (await db.select({ r2Key: document.r2Key }).from(document).where(eq(document.userId, userId))).map(
    (row) => row.r2Key,
  );

  await db.batch(statements);

  for (const keys of chunk(r2Keys, R2_DELETE_CHUNK)) {
    try {
      await deps.documents.delete(keys);
    } catch (error) {
      log.error('user_data.documents_delete_failed', { count: keys.length, error });
    }
  }
}
