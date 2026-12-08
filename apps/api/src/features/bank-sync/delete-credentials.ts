import { eq } from 'drizzle-orm'
import type { Db } from '../../db'
import { bankCredential } from './bank-credential.schema'
import type { CredentialsStatus } from './get-credentials'

/** Removes the user's credential. Deleting one that is not there is not an error. */
export async function deleteCredentials(db: Db, userId: string, enabled: boolean): Promise<CredentialsStatus> {
  await db.delete(bankCredential).where(eq(bankCredential.userId, userId))
  return { enabled, configured: false, appId: null }
}
