import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { account, rateLimit, user } from '../auth/auth.schema';
import { countAttempt } from '../auth/count-attempt';

/** What the user types before an action that cannot be undone: their password and their own email. */
export const confirmIdentityInput = z.object({
  password: z.string().min(1),
  confirmation: z.string().min(1),
});

export type ConfirmIdentityInput = z.infer<typeof confirmIdentityInput>;

const IDENTITY_LIMIT = { max: 5, windowMs: 60 * 60 * 1000 };

/**
 * The `rate_limit` key for a user's failed password checks. Deleting the account and starting over
 * share it: they check the same password, so two counters would double the guesses. The prefix is
 * from when only the account delete used it; renaming it would reset the counters already stored.
 */
const identityRateLimitKey = (userId: string) => `delete-account:${userId}`;

export type PasswordVerifier = (data: { password: string; hash: string }) => Promise<boolean>;

/**
 * Refuses a guest, a wrong email, too many attempts and a wrong password, in that order, and
 * returns the user's role. A correct password clears the failed-attempt counter, so an action that
 * fails later can be retried fresh.
 */
export async function confirmIdentity(
  db: Db,
  userId: string,
  input: ConfirmIdentityInput,
  verifyPassword: PasswordVerifier,
) {
  const owner = await db
    .select({ email: user.email, role: user.role, isAnonymous: user.isAnonymous })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  if (!owner || owner.isAnonymous === true) throw new AppError('guest_not_allowed', 403);

  const confirmation = input.confirmation.trim().toLowerCase();
  if (confirmation !== owner.email.trim().toLowerCase()) {
    throw new AppError('email_confirmation_mismatch', 400);
  }

  // Counted before verifying, so no burst can evaluate more passwords than the hourly cap.
  const key = identityRateLimitKey(userId);
  if (!(await countAttempt(db, key, IDENTITY_LIMIT))) throw new AppError('rate_limited', 429);

  const credential = await db
    .select({ password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, 'credential')))
    .get();
  const passwordOk = credential?.password
    ? await verifyPassword({ password: input.password, hash: credential.password })
    : false;
  if (!passwordOk) throw new AppError('wrong_password', 403);

  await db.delete(rateLimit).where(eq(rateLimit.key, key));
  return { role: owner.role };
}
