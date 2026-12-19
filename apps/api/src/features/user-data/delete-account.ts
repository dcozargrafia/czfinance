import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { log } from '../../shared/log';
import { account, rateLimit, user } from '../auth/auth.schema';
import { bankConnection } from '../bank-sync/bank-connection.schema';
import { revokeStoredSession } from '../bank-sync/revoke-session';
import type { DocumentBucket } from '../documents/document-bucket';
import { document } from '../documents/document.schema';
import { deleteOwnedRows } from './delete-owned-rows';

export const deleteAccountInput = z.object({
  password: z.string().min(1),
  confirmation: z.string().min(1),
});

export type DeleteAccountInput = z.infer<typeof deleteAccountInput>;

export const DELETE_ACCOUNT_MAX_ATTEMPTS = 5;
export const DELETE_ACCOUNT_WINDOW_MS = 60 * 60 * 1000;

/** The NOT NULL violation the batch guard raises, so its abort is recognisable as the admin rule. */
const LAST_SUPER_ADMIN_GUARD = 'NOT NULL constraint failed: user.name';

/** True when `userId` is an active super_admin and no other active super_admin exists. */
function lastSuperAdminSql(userId: string) {
  return sql`(
    exists (select 1 from user where id = ${userId} and role = 'super_admin')
    and not exists (
      select 1 from user u
      where u.role = 'super_admin' and u.id <> ${userId}
        and coalesce(u.is_anonymous, 0) = 0 and coalesce(u.banned, 0) = 0
    )
  )`;
}

/** R2 deletes at most 1000 keys per call. */
const R2_DELETE_CHUNK = 1000;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The `rate_limit` key for an account's failed password checks. */
export const deleteAccountRateLimitKey = (userId: string) => `delete-account:${userId}`;

type PasswordVerifier = (data: { password: string; hash: string }) => Promise<boolean>;

export type DeleteAccountDeps = {
  verifyPassword: PasswordVerifier;
  documents: DocumentBucket<string | string[]>;
  bankSecret: string | undefined;
};

/**
 * Deletes an account and all its data: every refusal (guest, wrong confirmation, rate limit, wrong
 * password, last super_admin) runs before any side effect; then the bank sessions are revoked best
 * effort, one atomic batch removes every owned row, and the R2 objects are deleted best effort.
 * A correct password clears the failed-attempt counter, so a failed batch can be retried fresh.
 */
export async function deleteAccount(db: Db, userId: string, input: DeleteAccountInput, deps: DeleteAccountDeps) {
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
  const key = deleteAccountRateLimitKey(userId);
  const now = Date.now();
  const windowStart = now - DELETE_ACCOUNT_WINDOW_MS;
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
      setWhere: sql`${rateLimit.lastRequest} <= ${windowStart} or ${rateLimit.count} < ${DELETE_ACCOUNT_MAX_ATTEMPTS}`,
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
    ? await deps.verifyPassword({ password: input.password, hash: credential.password })
    : false;
  if (!passwordOk) throw new AppError('wrong_password', 403);

  if (owner.role === 'super_admin') {
    const guard = await db.get<{ last: number }>(sql`select ${lastSuperAdminSql(userId)} as last`);
    if (guard?.last) throw new AppError('last_super_admin', 409);
  }

  await db.delete(rateLimit).where(eq(rateLimit.key, key));

  // The batch removes the credentials the revoke needs, so each live consent is revoked first.
  const connections = await db
    .select({ sessionId: bankConnection.sessionId })
    .from(bankConnection)
    .where(eq(bankConnection.userId, userId));
  for (const { sessionId } of connections) {
    if (!sessionId) continue;
    try {
      await revokeStoredSession(db, userId, sessionId, deps.bankSecret);
    } catch (error) {
      // Best effort: a revoke that throws outside its own guard must not keep the account alive.
      log.error('bank_sync.session_revoke_failed', { error });
    }
  }

  // Read the keys before the batch removes their rows, so R2 can be cleaned after the commit.
  const r2Keys = (await db.select({ r2Key: document.r2Key }).from(document).where(eq(document.userId, userId))).map(
    (row) => row.r2Key,
  );

  // The last-super_admin check above is not serialized with this batch: two admins deleting at
  // once could both pass it. The batch's first statement repeats the guard at write time and
  // aborts it by setting a NOT NULL column to null, which rolls every table back.
  const guard = db
    .update(user)
    .set({ name: sql<string>`case when ${lastSuperAdminSql(userId)} then null else ${user.name} end` })
    .where(eq(user.id, userId));
  try {
    await db.batch([guard, ...deleteOwnedRows(db, userId)]);
  } catch (error) {
    if (error instanceof Error && error.message.includes(LAST_SUPER_ADMIN_GUARD)) {
      throw new AppError('last_super_admin', 409);
    }
    throw error;
  }

  for (const keys of chunk(r2Keys, R2_DELETE_CHUNK)) {
    try {
      await deps.documents.delete(keys);
    } catch (error) {
      log.error('user_data.documents_delete_failed', { count: keys.length, error });
    }
  }
}
