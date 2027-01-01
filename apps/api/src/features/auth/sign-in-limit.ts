import * as m from '@dqfinance/i18n/messages';
import { APIError, formCsrfMiddleware, type createAuthMiddleware } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { resolveLocale } from '../../shared/locale.ts';
import { log } from '../../shared/log.ts';
import { logSignInLimitReached } from './auth-events.ts';
import { rateLimit } from './auth.schema.ts';
import { countAttempt } from './count-attempt.ts';

type AuthHookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

const SIGN_IN_LIMIT = { max: 20, windowMs: 60 * 60 * 1000 };

/** The failed sign-ins of each account, wherever they come from. */
export type SignInLimit = {
  /** Counts one attempt, and says whether it is allowed. */
  count: (email: string) => Promise<boolean>;
  /** Forgets the attempts of a user who proved the account is theirs. Never throws. */
  clear: (user: { id: string; email: string }) => Promise<void>;
};

/**
 * The `rate_limit` key of an email. Keyed with the instance's secret, because a plain hash of an email
 * gives it away to whoever tries addresses. Lower case, as Better Auth looks the account up.
 */
async function signInLimitKey(secret: string, email: string): Promise<string> {
  const bytes = new TextEncoder();
  const algorithm = { name: 'HMAC', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('raw', bytes.encode(secret), algorithm, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, bytes.encode(email.toLowerCase()));
  return `sign-in-account:${Buffer.from(digest).toString('hex')}`;
}

export const createSignInLimit = (db: Db, secret: string): SignInLimit => ({
  count: async (email) => countAttempt(db, await signInLimitKey(secret, email), SIGN_IN_LIMIT),
  clear: async ({ id, email }) => {
    try {
      await db.delete(rateLimit).where(eq(rateLimit.key, await signInLimitKey(secret, email)));
    } catch (error) {
      // The sign-in or the new password is already saved: failing now would say it was not.
      log.error('auth.sign_in_limit_not_cleared', { userId: id, error });
    }
  },
});

/**
 * Counts a sign-in before its password is checked, and refuses it over the limit, the right password
 * included. Every attempt with an email counts until a session clears them: deciding here which ones
 * Better Auth will refuse for another reason would leave out any case the two judge differently.
 */
export async function enforceSignInLimit(ctx: AuthHookContext, limit: SignInLimit, canResetPassword: boolean) {
  const email: unknown = ctx.body?.email;
  if (typeof email !== 'string') return;
  // Better Auth runs this check inside the endpoint, after the hooks. Here first, so that a request
  // sent from another site never counts.
  await formCsrfMiddleware(ctx);
  if (await limit.count(email)) return;

  await logSignInLimitReached(ctx);
  const locale = resolveLocale(ctx.request?.headers.get('accept-language'));
  const message = canResetPassword
    ? m.auth_sign_in_limit_or_reset({}, { locale })
    : m.auth_sign_in_limit({}, { locale });
  throw APIError.from('TOO_MANY_REQUESTS', { code: 'TOO_MANY_FAILED_SIGN_INS', message });
}
