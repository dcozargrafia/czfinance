import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { bankCredential } from './bank-credential.schema';

/** What Settings shows: whether the instance has the secret, and whether the user stored a key. */
export type CredentialsStatus = {
  /** The instance has `BANK_CREDENTIALS_KEY`, so bank sync can run at all. */
  enabled: boolean;
  /** This user stored a credential. */
  configured: boolean;
  appId: string | null;
};

/** The status of the user's credential. The sealed key is never selected, so no route can return it. */
export async function getCredentials(db: Db, userId: string, enabled: boolean): Promise<CredentialsStatus> {
  const row = await db
    .select({ appId: bankCredential.appId })
    .from(bankCredential)
    .where(eq(bankCredential.userId, userId))
    .get();
  return { enabled, configured: row !== undefined, appId: row?.appId ?? null };
}
