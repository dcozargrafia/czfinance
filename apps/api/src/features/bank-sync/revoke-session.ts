import type { Db } from '../../db'
import { enableBanking } from './enable-banking-client'
import { readCredentials } from './read-credentials'

/**
 * Revokes a session at the bank, best effort: a key that can no longer be read or a session the
 * bank no longer knows must not block what the user asked for, which is a row that is gone.
 */
export async function revokeStoredSession(
  db: Db,
  userId: string,
  sessionId: string,
  secret: string | undefined,
): Promise<void> {
  try {
    await enableBanking(await readCredentials(db, userId, secret)).revokeSession(sessionId)
  } catch {
    // The provider failure is already logged by the client; the local rows are removed regardless.
  }
}
