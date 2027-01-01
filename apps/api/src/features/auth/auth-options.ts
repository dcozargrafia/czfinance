import * as m from '@dqfinance/i18n/messages';
import type { BetterAuthOptions } from 'better-auth';
import { admin, anonymous } from 'better-auth/plugins';
import { defaultAc, userAc } from 'better-auth/plugins/admin/access';
import { resolveLocale } from '../../shared/locale.ts';
import { log, safeMessage } from '../../shared/log.ts';
import { MIN_PASSWORD_LENGTH } from './confirm-password.ts';

const DAY_SECONDS = 24 * 60 * 60;

export const SIGN_UP_PATH = '/sign-up/email';
export const GUEST_SIGN_IN_PATH = '/sign-in/anonymous';

/** Moves a guest's ledger to the account the guest becomes when it signs up. */
export type OnGuestLink = (fromUserId: string, toUserId: string) => Promise<void>;

/**
 * Better Auth's own messages, as lines of our log. Of what comes with a message only an error is kept:
 * the rest can be the values of a query.
 */
const libraryLogger = {
  log: (level, message, ...details) => {
    const write = level === 'error' ? log.error : log.info;
    write('auth.library', { message: safeMessage(message), error: details.find((detail) => detail instanceof Error) });
  },
} satisfies BetterAuthOptions['logger'];

/**
 * What the full instance (`auth.ts`) and the session one (`session-auth.ts`) must agree on: both read
 * the same cookie and return the same user, so a setting that touches either belongs here, never in
 * one of the two.
 */
export const sharedAuthOptions = (secret: string, origin: string, database: BetterAuthOptions['database']) =>
  ({
    baseURL: origin,
    basePath: '/api/auth',
    secret,
    database,
    emailAndPassword: {
      enabled: true,
      // Better Auth reads it only where a password is created or changed, never on sign-in.
      minPasswordLength: MIN_PASSWORD_LENGTH,
      // Better Auth's default is one hour too; the number is here so the rule is visible.
      resetPasswordTokenExpiresIn: 3600,
      // Off by default. Someone who resets a password may be doing it because another person has it.
      revokeSessionsOnPasswordReset: true,
    },
    session: {
      // Thirty days without use: some people open the app less than once a week.
      expiresIn: 30 * DAY_SECONDS,
      // Better Auth's default too; the number is here so the rule is visible.
      updateAge: DAY_SECONDS,
    },
    // The limiter only turns on when NODE_ENV is production, and a Worker never sets it:
    // without this the whole auth surface (sign-in, password reset, OAuth registration) is unthrottled.
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 60,
      customRules: {
        // A read, not a credential check: the shell re-reads it on every navigation and preload,
        // and the base rule (60 per minute) throttled ordinary use of a signed-in app.
        '/get-session': false,
        '/sign-in/email': { window: 300, max: 10 },
        '/request-password-reset': { window: 3600, max: 5 },
        // Each one is a new guest with a ledger of its own.
        [GUEST_SIGN_IN_PATH]: { window: 3600, max: 20 },
        // A code short enough to guess in a few thousand tries stays out of reach.
        [SIGN_UP_PATH]: { window: 3600, max: 10 },
      },
    },
    logger: libraryLogger,
    // An unexpected failure leaves Better Auth, so `onError` (`shared/http.ts`) logs and answers it like
    // any other. A refusal is still answered by Better Auth.
    onAPIError: { throw: true },
    advanced: {
      // Cloudflare sets the real client IP here; without it every visitor shares one bucket.
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
    },
    // The OAuth provider issues tokens through /oauth2/token; the session JWT endpoint is not needed.
    // A guest is deleted when it signs up, or by the daily run, which removes its files too.
    disabledPaths: ['/token', '/delete-anonymous-user'],
  }) satisfies BetterAuthOptions;

/**
 * What a super_admin may do through Better Auth's admin routes: what the console at `/admin` offers and
 * nothing else. A permission added here opens its routes on every instance (`admin-role.test.ts` lists them).
 */
const superAdminRole = defaultAc.newRole({ user: ['list', 'set-role', 'ban'] });

/** The role and the guest flag: the plugins that put fields on the user a session returns. */
export const userPlugins = (onGuestLink?: OnGuestLink) =>
  [
    admin({
      defaultRole: 'user',
      adminRoles: ['super_admin'],
      roles: {
        super_admin: superAdminRole,
        user: userAc,
      },
    }),
    // A guest: a real user with no email the person owns, so the app can be explored.
    // The plugin deletes that user when the guest signs up, after moving its ledger over.
    anonymous({
      generateName: (ctx) => m.guest_name({}, { locale: resolveLocale(ctx.request?.headers.get('accept-language')) }),
      onLinkAccount: async ({ anonymousUser, newUser }) => {
        await onGuestLink?.(anonymousUser.user.id, newUser.user.id);
      },
    }),
  ] as const;
