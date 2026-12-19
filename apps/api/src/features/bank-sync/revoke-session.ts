import type { Db } from '../../db';
import { log } from '../../shared/log';
import { enableBanking } from './enable-banking-client';
import { readCredentials } from './read-credentials';

/**
 * Revokes a session at the bank, best effort: a key that can no longer be read or a session the
 * bank no longer knows must not block what the user asked for, which is a row that is gone. It says
 * whether the consent is gone at the bank too, so the caller can tell the user when it is not.
 */
export async function revokeStoredSession(
  db: Db,
  userId: string,
  sessionId: string,
  secret: string | undefined,
): Promise<boolean> {
  try {
    await enableBanking(await readCredentials(db, userId, secret)).revokeSession(sessionId);
    return true;
  } catch (error) {
    // The session id never reaches a log; a provider failure already has its own event.
    log.error('bank_sync.session_revoke_failed', { error });
    return false;
  }
}
