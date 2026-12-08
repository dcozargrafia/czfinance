import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../db'
import { aesKeyFrom, encrypt } from '../../shared/aes-gcm'
import { AppError } from '../../shared/errors'
import { user } from '../auth/auth.schema'
import { bankCredential } from './bank-credential.schema'
import { blocksBankCredentials } from './bank-credentials-guest-rule'
import type { CredentialsStatus } from './get-credentials'
import { isRs256PrivateKey, MAX_PRIVATE_KEY_CHARS } from './private-key'

export const saveCredentialsInput = z.object({
  appId: z.uuid(),
  privateKey: z.string().trim().min(1).max(MAX_PRIVATE_KEY_CHARS),
})

/**
 * The instance secret that seals stored keys, or null when it is absent or is not 32 bytes of base64:
 * without a usable secret bank sync is off, so the settings page never offers a form every save would
 * fail, and a bad secret never throws (the rule `emailSenderFrom` follows for email).
 */
export function bankSyncSecret(value: string | undefined): string | null {
  const secret = value?.trim()
  if (!secret) return null
  try {
    return atob(secret).length === 32 ? secret : null
  } catch {
    return null
  }
}

/** Refuses a guest. The rule itself is in `bank-credentials-guest-rule.ts`. */
async function refuseGuest(db: Db, userId: string) {
  const row = await db.select({ isAnonymous: user.isAnonymous }).from(user).where(eq(user.id, userId)).get()
  if (blocksBankCredentials(row)) throw new AppError('guest_not_allowed', 403)
}

/** Stores the user's application key sealed with their id as AAD, replacing the one they had. */
export async function saveCredentials(
  db: Db,
  userId: string,
  input: z.infer<typeof saveCredentialsInput>,
  secret: string | undefined,
): Promise<CredentialsStatus> {
  await refuseGuest(db, userId)
  const instanceSecret = bankSyncSecret(secret)
  if (!instanceSecret) throw new AppError('bank_sync_not_configured', 503)
  if (!(await isRs256PrivateKey(input.privateKey))) throw new AppError('bank_key_invalid', 400)
  const sealed = await encrypt(input.privateKey, userId, await aesKeyFrom(instanceSecret))
  await db
    .insert(bankCredential)
    .values({ userId, appId: input.appId, keyCiphertext: sealed.ciphertext, keyIv: sealed.iv })
    .onConflictDoUpdate({
      target: bankCredential.userId,
      set: { appId: input.appId, keyCiphertext: sealed.ciphertext, keyIv: sealed.iv, createdAt: new Date() },
    })
  return { enabled: true, configured: true, appId: input.appId }
}
