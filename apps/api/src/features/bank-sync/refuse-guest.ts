import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { user } from '../auth/auth.schema';
import { blocksBankCredentials } from './bank-credentials-guest-rule';

/** Refuses a guest: it has no account of its own to attach a bank to. */
export async function refuseGuest(db: Db, userId: string) {
  const row = await db.select({ isAnonymous: user.isAnonymous }).from(user).where(eq(user.id, userId)).get();
  if (blocksBankCredentials(row)) throw new AppError('guest_not_allowed', 403);
}
