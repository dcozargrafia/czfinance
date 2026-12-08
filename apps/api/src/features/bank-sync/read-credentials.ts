import { eq } from 'drizzle-orm'
import type { Db } from '../../db'
import { aesKeyFrom, decrypt } from '../../shared/aes-gcm'
import { AppError } from '../../shared/errors'
import { bankCredential } from './bank-credential.schema'
import type { EnableBankingCredentials } from './enable-banking-client'
import { bankSyncSecret } from './save-credentials'

/**
 * The user's application id and key, unsealed for the one request that signs a JWT with it. The
 * key is opened with the user id as additional authenticated data, so only its owner's request can
 * open it. It is never returned and never logged.
 */
export async function readCredentials(
  db: Db,
  userId: string,
  secret: string | undefined,
): Promise<EnableBankingCredentials> {
  const instanceSecret = bankSyncSecret(secret)
  if (!instanceSecret) throw new AppError('bank_sync_not_configured', 503)
  const row = await db.select().from(bankCredential).where(eq(bankCredential.userId, userId)).get()
  if (!row) throw new AppError('bank_credentials_missing', 409)
  const privateKey = await decrypt(
    { ciphertext: row.keyCiphertext, iv: row.keyIv },
    userId,
    await aesKeyFrom(instanceSecret),
  )
  return { appId: row.appId, privateKey }
}
