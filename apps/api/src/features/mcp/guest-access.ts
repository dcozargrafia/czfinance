import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { user } from '../auth/auth.schema';
import { userSettings } from '../settings/settings.schema';
import { blocksMcp } from './guest-rule';

/**
 * The check lives here and not only at the authorization endpoint, so a token that was issued
 * some other way (a guest that signed up, and whose user no longer exists) is refused too.
 */
export async function getMcpLocale(db: Db, userId: string): Promise<Locale | null> {
  const row = await db
    .select({ isAnonymous: user.isAnonymous, locale: userSettings.locale })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(eq(user.id, userId))
    .get();
  return row && !blocksMcp(row) ? (row.locale ?? 'en') : null;
}
