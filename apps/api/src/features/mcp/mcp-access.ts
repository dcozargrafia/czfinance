import { and, eq, exists, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { oauthConsent, user } from '../auth/auth.schema';
import { userSettings } from '../settings/settings.schema';
import { blocksMcp } from './mcp-access-rule';

/** What the access token says: its user, the agent it was issued to and when, in seconds. */
type TokenClaims = { sub?: string; azp?: unknown; iat?: number };

type McpAccess =
  | { status: 'granted'; userId: string; locale: Locale }
  /** An account that may not reach the tools: a guest, a banned user or one that is gone. */
  | { status: 'denied' }
  /** The user no longer authorizes this agent, so it has to ask again. */
  | { status: 'disconnected' };

/**
 * The check runs on every request and not only at the authorization endpoint, so it follows the
 * account as it is now: a token issued before (to a guest that signed up, and whose user no longer
 * exists, or to a user banned since) is refused too.
 *
 * A token is valid by its signature until it expires, so the consent is what cuts it at once: a new
 * password deletes it (`auth/password-disconnect.ts`). The one the user gives later is newer than the
 * old token, which stays out. A client with `skipConsent` would never have one, so it cannot enter.
 */
export async function getMcpAccess(db: Db, { sub, azp, iat }: TokenClaims): Promise<McpAccess> {
  if (!sub || typeof azp !== 'string' || iat === undefined) return { status: 'disconnected' };
  const consent = db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(
      and(
        eq(oauthConsent.userId, user.id),
        eq(oauthConsent.clientId, azp),
        // `iat` has no milliseconds: without the floor, a token issued right after its consent looks older.
        sql`${oauthConsent.createdAt} / 1000 <= ${iat}`,
      ),
    );
  const row = await db
    .select({
      isAnonymous: user.isAnonymous,
      banned: user.banned,
      banExpires: user.banExpires,
      locale: userSettings.locale,
      authorized: sql`${exists(consent)}`.mapWith(Boolean),
    })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(eq(user.id, sub))
    .get();
  if (!row || blocksMcp(row)) return { status: 'denied' };
  return row.authorized ? { status: 'granted', userId: sub, locale: row.locale ?? 'en' } : { status: 'disconnected' };
}
