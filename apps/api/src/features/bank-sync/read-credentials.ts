import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { aesKeyFrom, decrypt } from '../../shared/aes-gcm';
import { AppError } from '../../shared/errors';
import { bankCredential } from './bank-credential.schema';
import type { EnableBankingCredentials } from './enable-banking-client';
import { bankSyncSecret } from './save-credentials';

/** One stored credential row: the columns it takes to open the key, and nothing else. */
export type SealedCredential = { appId: string; keyCiphertext: string; keyIv: string };

/**
 * The user's application id and key, unsealed for the one request that signs a JWT with it. The
 * key is opened with the user id as additional authenticated data, so only its owner's request can
 * open it. It is never returned and never logged.
 */
export async function unsealCredentials(
  row: SealedCredential,
  userId: string,
  secret: string | undefined,
): Promise<EnableBankingCredentials> {
  const instanceSecret = bankSyncSecret(secret);
  if (!instanceSecret) throw new AppError('bank_sync_not_configured', 503);
  const privateKey = await decrypt(
    { ciphertext: row.keyCiphertext, iv: row.keyIv },
    userId,
    await aesKeyFrom(instanceSecret),
  );
  return { appId: row.appId, privateKey };
}

/**
 * The same, read from the user's row. A caller that already selected the columns (the scheduled
 * sync reads them with the links, to spend one query instead of two) calls `unsealCredentials`.
 */
export async function readCredentials(
  db: Db,
  userId: string,
  secret: string | undefined,
): Promise<EnableBankingCredentials> {
  // A missing secret is answered before any row is read: bank sync is off, whether or not the user
  // ever stored a credential (the order the routes already answer in).
  if (!bankSyncSecret(secret)) throw new AppError('bank_sync_not_configured', 503);
  const row = await db.select().from(bankCredential).where(eq(bankCredential.userId, userId)).get();
  if (!row) throw new AppError('bank_credentials_missing', 409);
  return unsealCredentials(row, userId, secret);
}
