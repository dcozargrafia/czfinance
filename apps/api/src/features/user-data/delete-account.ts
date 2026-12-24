import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { user } from '../auth/auth.schema';
import { confirmIdentity, type ConfirmIdentityInput, type PasswordVerifier } from './confirm-identity';
import { deleteOwnedRows } from './delete-owned-rows';
import { eraseUserData, type EraseDeps } from './erase-user-data';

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

/**
 * Deletes an account and all its data: every refusal (guest, wrong confirmation, rate limit, wrong
 * password, last super_admin) runs before any side effect, and then everything the user owns goes,
 * the user row included.
 */
export async function deleteAccount(
  db: Db,
  userId: string,
  input: ConfirmIdentityInput,
  deps: EraseDeps & { verifyPassword: PasswordVerifier },
) {
  const owner = await confirmIdentity(db, userId, input, deps.verifyPassword);
  if (owner.role === 'super_admin') {
    const guard = await db.get<{ last: number }>(sql`select ${lastSuperAdminSql(userId)} as last`);
    if (guard?.last) throw new AppError('last_super_admin', 409);
  }

  // The last-super_admin check above is not serialized with this batch: two admins deleting at
  // once could both pass it. The batch's first statement repeats the guard at write time and
  // aborts it by setting a NOT NULL column to null, which rolls every table back.
  const guard = db
    .update(user)
    .set({ name: sql<string>`case when ${lastSuperAdminSql(userId)} then null else ${user.name} end` })
    .where(eq(user.id, userId));
  try {
    await eraseUserData(db, userId, [guard, ...deleteOwnedRows(db, userId)], deps);
  } catch (error) {
    if (error instanceof Error && error.message.includes(LAST_SUPER_ADMIN_GUARD)) {
      throw new AppError('last_super_admin', 409);
    }
    throw error;
  }
}
