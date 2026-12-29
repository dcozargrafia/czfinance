import type { Db } from './db';
import type { Auth } from './features/auth/auth';
import type { SessionAuth } from './features/auth/session-auth';
import type { EmailEnv } from './features/email/email-sender.ts';
import type { Locale } from './shared/locale';

export type AppEnv = {
  Bindings: CloudflareBindings & {
    // Web Push (VAPID) keys: secrets set with `wrangler secret put`, or .dev.vars locally.
    // Absent means push notifications are off, and the public-key route answers 503.
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    VAPID_SUBJECT?: string;
    // Shared invite code that gates sign-up: optional secret set with `wrangler secret put`,
    // or .dev.vars locally. Accepted in invite_only mode and defaults an unconfigured instance to invite_only.
    SIGNUP_INVITE_CODE?: string;
    // Optional email promoted to super_admin on sign-in when an existing deployment has no super_admin yet.
    SUPER_ADMIN_EMAIL?: string;
    // Seals the bank credentials users upload: base64 of 32 random bytes
    // (`openssl rand -base64 32`). Absent means bank sync is off, and the settings section says so.
    BANK_CREDENTIALS_KEY?: string;
    // Transactional email: optional. Absent or incomplete means email is off; EMAIL_PROVIDER
    // picks one provider when it is set. See features/email/email-sender.ts.
  } & EmailEnv;
  Variables: {
    db: Db;
    // Reads the session and nothing else. The instance that signs people in and serves OAuth is in AuthServerEnv.
    sessionAuth: SessionAuth;
    // From Accept-Language; used for error messages and translated names.
    locale: Locale;
    // Per-request correlation id for structured error logs.
    requestId: string;
    // Set by requireSession; only present on session-protected routes.
    userId: string;
  };
};

/**
 * The env of `/api/auth/*`, `/.well-known/*` and `/mcp`, the only routes with the full Better Auth
 * instance: creating it already costs a D1 read, so a REST route must not reach for it.
 */
export type AuthServerEnv = AppEnv & { Variables: { auth: Auth } };
