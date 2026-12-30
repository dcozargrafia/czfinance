import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { user } from '../auth/auth.schema';
import { userSettings } from '../settings/settings.schema';
import { blocksMcp } from './mcp-access-rule';

/**
 * The check runs on every request and not only at the authorization endpoint, so it follows the
 * account as it is now: a token issued before (to a guest that signed up, and whose user no longer
 * exists, or to a user banned since) is refused too.
 */
export async function getMcpLocale(db: Db, userId: string): Promise<Locale | null> {
  const row = await db
    .select({
      isAnonymous: user.isAnonymous,
      banned: user.banned,
      banExpires: user.banExpires,
      locale: userSettings.locale,
    })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(eq(user.id, userId))
    .get();
  return row && !blocksMcp(row) ? (row.locale ?? 'en') : null;
}
