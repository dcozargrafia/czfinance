import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { account, rateLimit, user } from '../auth/auth.schema';

/** What the user types before an action that cannot be undone: their password and their own email. */
export const confirmIdentityInput = z.object({
  password: z.string().min(1),
  confirmation: z.string().min(1),
});

export type ConfirmIdentityInput = z.infer<typeof confirmIdentityInput>;

const IDENTITY_MAX_ATTEMPTS = 5;
const IDENTITY_WINDOW_MS = 60 * 60 * 1000;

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

  // Count the attempt before verifying, in one statement: concurrent requests serialize on the
  // row, so no burst can evaluate more than the hourly cap, and the upsert cannot race an insert.
  const key = identityRateLimitKey(userId);
  const now = Date.now();
  const windowStart = now - IDENTITY_WINDOW_MS;
  const attempt = await db
    .insert(rateLimit)
    .values({ id: crypto.randomUUID(), key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql<number>`case when ${rateLimit.lastRequest} <= ${windowStart} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: now,
      },
      // Nobody new counts once the window holds the cap: a refused attempt leaves the row alone,
      // so hammering the endpoint never extends the lockout.
      setWhere: sql`${rateLimit.lastRequest} <= ${windowStart} or ${rateLimit.count} < ${IDENTITY_MAX_ATTEMPTS}`,
    })
    .returning({ count: rateLimit.count })
    .get();
  if (!attempt) throw new AppError('rate_limited', 429);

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
