import { mcp } from '@better-auth/mcp';
import * as m from '@dqfinance/i18n/messages';
import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import { resolveLocale } from '../../shared/locale.ts';
import { log } from '../../shared/log.ts';
import { emailSenderFrom, type EmailEnv, type EmailMessage, type EmailSender } from '../email/email-sender.ts';
import { passwordResetMessage } from '../email/password-reset-message.ts';
import type { WaitUntil } from '../push/send-push.ts';
import { logAuthEvent, logFirstSuperAdmin, requestIdOf, SIGN_IN_PATH } from './auth-events.ts';
import { GUEST_SIGN_IN_PATH, sharedAuthOptions, SIGN_UP_PATH, userPlugins, type OnGuestLink } from './auth-options.ts';
import { confirmPasswordProblem, MIN_PASSWORD_LENGTH, type PasswordConfirmProblem } from './confirm-password.ts';
import { acceptsInviteCode, inviteCodeFrom, superAdminEmailFrom, type AccessEnv } from './invite-code.ts';
import { isLeakedPassword } from './leaked-password.ts';
import {
  CHANGE_PASSWORD_PATH,
  createPasswordDisconnect,
  RESET_PASSWORD_PATH,
  type DropPushDevices,
} from './password-disconnect.ts';
import { enforceSignInLimit, type SignInLimit } from './sign-in-limit.ts';

// /mcp requires all of them, so per-feature scopes would add nothing yet; split them when tools check scopes individually.
export const MCP_SCOPES = ['finance:read', 'finance:write'] as const;

export const mcpResource = (origin: string) => `${origin}/mcp`;

export type RegistrationMode = 'open' | 'invite_only' | 'closed';

/**
 * Instance-level access callbacks wired at the composition root (`index.ts`), keeping `auth/`
 * independent from `admin/` and testable without D1.
 */
export type AuthAccessControl = {
  /** True when zero non-anonymous users exist in the database. */
  needsSetup: () => Promise<boolean>;
  /** Effective registration mode and demo toggle. */
  getInstancePolicy: () => Promise<{ registrationMode: RegistrationMode; demoEnabled: boolean }>;
  /** Returns the matching active DB invite ID for a raw token (and email if restricted), or null. */
  findValidInvite: (rawToken: string, email?: string) => Promise<string | null>;
  /** Atomically increments uses_count if still active; returns false if a concurrent sign-up took the last use. */
  consumeInvite: (inviteId: string) => Promise<boolean>;
  /** Gives a reserved use back when the sign-up it was taken for created no user; never drops below zero. */
  releaseInvite: (inviteId: string) => Promise<void>;
  /**
   * Atomically promotes a user to super_admin only if no super_admin exists yet. Used for the first real
   * user and for SUPER_ADMIN_EMAIL; the hook compares the email before calling it.
   */
  promoteIfFirstSuperAdmin: (userId: string) => Promise<boolean>;
  /** Counts active (non-anonymous, non-banned) super_admins other than `excludeUserId`. */
  countOtherSuperAdmins: (excludeUserId: string) => Promise<number>;
};

/** The page the reset link lands on; the web reads the token from its query. */
const RESET_PASSWORD_PAGE = '/reset-password';

/** The OAuth endpoint that hands an access token to an agent. A guest never gets one. */
const AUTHORIZE_PATH = '/oauth2/authorize';

const ADMIN_MUTATION_PATHS = new Set([
  '/admin/set-role',
  '/admin/ban-user',
  '/admin/remove-user',
  // It takes `data.role` too, so it can demote without ever calling set-role.
  '/admin/update-user',
]);

/** The field each route repeats: sign-up repeats the password, the others the new one. */
const CONFIRMED_PASSWORD_FIELD = {
  '/sign-up/email': 'password',
  [CHANGE_PASSWORD_PATH]: 'newPassword',
  [RESET_PASSWORD_PATH]: 'newPassword',
} as const;

/** Better Auth error codes, so a client can tell the cases apart. */
const CONFIRM_PROBLEM_CODE = {
  missing: 'PASSWORD_CONFIRMATION_MISSING',
  mismatch: 'PASSWORD_CONFIRMATION_MISMATCH',
  too_short: 'PASSWORD_TOO_SHORT',
} as const satisfies Record<PasswordConfirmProblem, string>;

/** The translated message for each case. */
const CONFIRM_PROBLEM_MESSAGE = {
  missing: 'auth_password_confirm_missing',
  mismatch: 'auth_password_confirm_mismatch',
  too_short: 'auth_password_too_short',
} as const satisfies Record<PasswordConfirmProblem, keyof typeof m>;

type PendingSignUp = {
  bootstrap: boolean;
  inviteId: string | null;
};

/**
 * Runs before every Better Auth endpoint, on the raw body.
 * - a guest may not authorize an agent: no access token is issued for a guest session;
 * - anonymous sign-in is blocked when demoEnabled is false;
 * - sign-up enforces registrationMode (open / invite_only / closed) unless needsSetup is true;
 * - admin user mutations refuse self-demote/self-ban and removing the last super_admin;
 * - a sign-in is counted against its account, and refused over the limit;
 * - the repeated password is checked here, so a client that skips the field still fails;
 * - a new password found in known leaks is refused, before it spends an invite or a reset link;
 * - a password change always closes the other sessions, whatever the client asks for;
 * - a reset request without a target gets the page the link must land on.
 * Better Auth's own body schemas drop `confirmPassword` and `inviteCode` afterwards, and neither is stored.
 */
function createHooks(
  origin: string,
  envInviteCode: string | null,
  superAdminEmail: string | null,
  readResetOwner: ReturnType<typeof createPasswordDisconnect>['readResetOwner'],
  canResetPassword: boolean,
  access?: AuthAccessControl,
  signInLimit?: SignInLimit,
) {
  let pendingSignUp: PendingSignUp | null = null;

  const before = createAuthMiddleware(async (ctx) => {
    // Held by this sign-up until every check in this hook has passed; see the consume before its end.
    let reservedInviteId: string | null = null;

    if (ctx.path === SIGN_IN_PATH && signInLimit) await enforceSignInLimit(ctx, signInLimit, canResetPassword);

    if (ctx.path === AUTHORIZE_PATH) {
      const session = await getSessionFromCtx(ctx, { disableRefresh: true });
      if (session?.user.isAnonymous) {
        throw APIError.from('FORBIDDEN', { code: 'GUEST_MCP_DENIED', message: m.guest_mcp_denied() });
      }
    }

    if (ctx.path === GUEST_SIGN_IN_PATH && access) {
      const policy = await access.getInstancePolicy();
      if (!policy.demoEnabled) {
        const locale = resolveLocale(ctx.request?.headers.get('accept-language'));
        throw APIError.from('FORBIDDEN', { code: 'DEMO_DISABLED', message: m.auth_demo_disabled({}, { locale }) });
      }
    }

    if (ADMIN_MUTATION_PATHS.has(ctx.path)) {
      const session = await getSessionFromCtx(ctx, { disableRefresh: true });
      const targetUserId = typeof ctx.body?.userId === 'string' ? ctx.body.userId : null;
      const updatedRole = ctx.body?.data?.role;
      const demotingOrRemoving =
        ctx.path === '/admin/ban-user' ||
        ctx.path === '/admin/remove-user' ||
        (ctx.path === '/admin/set-role' && ctx.body?.role !== 'super_admin') ||
        (ctx.path === '/admin/update-user' && updatedRole !== undefined && updatedRole !== 'super_admin');

      if (session && targetUserId && demotingOrRemoving) {
        const locale = resolveLocale(ctx.request?.headers.get('accept-language'));
        if (targetUserId === session.user.id) {
          throw APIError.from('BAD_REQUEST', {
            code: 'CANNOT_MODIFY_SELF',
            message: m.admin_cannot_modify_self({}, { locale }),
          });
        }
        if (access && (await access.countOtherSuperAdmins(targetUserId)) === 0) {
          throw APIError.from('BAD_REQUEST', {
            code: 'LAST_SUPER_ADMIN',
            message: m.admin_last_super_admin({}, { locale }),
          });
        }
      }
    }

    if (ctx.path === '/request-password-reset') {
      if (ctx.body?.redirectTo) return;
      return { context: { body: { ...ctx.body, redirectTo: `${origin}${RESET_PASSWORD_PAGE}` } } };
    }

    if (ctx.path === SIGN_UP_PATH) {
      pendingSignUp = null;
      const needsSetup = access ? await access.needsSetup() : false;
      if (needsSetup) {
        pendingSignUp = { bootstrap: true, inviteId: null };
      } else {
        const mode: RegistrationMode = access
          ? (await access.getInstancePolicy()).registrationMode
          : envInviteCode
            ? 'invite_only'
            : 'open';

        if (mode === 'closed') {
          const locale = resolveLocale(ctx.request?.headers.get('accept-language'));
          throw APIError.from('FORBIDDEN', {
            code: 'REGISTRATION_CLOSED',
            message: m.auth_registration_closed({}, { locale }),
          });
        }

        if (mode === 'invite_only') {
          const given = ctx.body?.inviteCode;
          const matchesEnv = envInviteCode !== null && acceptsInviteCode(given, envInviteCode);
          if (!matchesEnv) {
            const signUpEmail = typeof ctx.body?.email === 'string' ? ctx.body.email : undefined;
            const inviteId =
              typeof given === 'string' && given.trim() !== '' && access
                ? await access.findValidInvite(given, signUpEmail)
                : null;
            if (!inviteId) {
              const locale = resolveLocale(ctx.request?.headers.get('accept-language'));
              throw APIError.from('FORBIDDEN', {
                code: 'SIGNUP_INVITE_CODE_INVALID',
                message: m.auth_signup_invite_code_invalid({}, { locale }),
              });
            }
            reservedInviteId = inviteId;
          }
        }
      }
    }

    const field = CONFIRMED_PASSWORD_FIELD[ctx.path as keyof typeof CONFIRMED_PASSWORD_FIELD];
    if (field) {
      const problem = confirmPasswordProblem(ctx.body?.[field], ctx.body?.confirmPassword);
      if (problem) {
        const locale = resolveLocale(ctx.request?.headers.get('accept-language'));
        const message =
          problem === 'too_short'
            ? m.auth_password_too_short({ min: MIN_PASSWORD_LENGTH }, { locale })
            : m[CONFIRM_PROBLEM_MESSAGE[problem]]({}, { locale });
        throw APIError.from('BAD_REQUEST', {
          code: CONFIRM_PROBLEM_CODE[problem],
          message,
        });
      }

      // A dead link changes nothing, so Better Auth refuses it without asking about the password.
      const canChange = ctx.path !== RESET_PASSWORD_PATH || (await readResetOwner(ctx));
      const password: unknown = ctx.body?.[field];
      if (canChange && typeof password === 'string' && (await isLeakedPassword(password, requestIdOf(ctx)))) {
        const locale = resolveLocale(ctx.request?.headers.get('accept-language'));
        throw APIError.from('BAD_REQUEST', {
          code: 'PASSWORD_COMPROMISED',
          message: m.auth_password_leaked({}, { locale }),
        });
      }
    }

    if (ctx.path === CHANGE_PASSWORD_PATH) return { context: { body: { ...ctx.body, revokeOtherSessions: true } } };

    if (!reservedInviteId) return;
    // Reserve last, so a refusal above never spends a use. The guarded update is what caps N uses at
    // N accounts; a sign-up the endpoint still refuses is released by the `after` hook below.
    if (!(await access?.consumeInvite(reservedInviteId))) {
      const locale = resolveLocale(ctx.request?.headers.get('accept-language'));
      throw APIError.from('FORBIDDEN', {
        code: 'SIGNUP_INVITE_CODE_INVALID',
        message: m.auth_signup_invite_code_invalid({}, { locale }),
      });
    }
    pendingSignUp = { bootstrap: false, inviteId: reservedInviteId };
  });

  const after = createAuthMiddleware(async (ctx) => {
    await logAuthEvent(ctx);
    const signedIn = ctx.path === SIGN_IN_PATH ? ctx.context.newSession?.user : undefined;
    if (signedIn) await signInLimit?.clear(signedIn);
    if (!access) return;

    const promote = async (userId: string) => {
      if (await access.promoteIfFirstSuperAdmin(userId)) logFirstSuperAdmin(ctx, userId);
    };

    if (ctx.path === SIGN_UP_PATH) {
      const pending = pendingSignUp;
      pendingSignUp = null;
      const createdUser = ctx.context.newSession?.user;
      if (!createdUser) {
        // The use was reserved before the endpoint ran, and Better Auth still calls this hook after an
        // endpoint refusal (a duplicate email, for one), so give back a use that created nothing.
        if (pending?.inviteId) await access.releaseInvite(pending.inviteId);
        return;
      }

      if (pending?.bootstrap) {
        await promote(createdUser.id);
      }

      if (superAdminEmail && createdUser.email.toLowerCase() === superAdminEmail) {
        await promote(createdUser.id);
      }
      return;
    }

    if (ctx.path === SIGN_IN_PATH && superAdminEmail) {
      const signedInUser = ctx.context.newSession?.user;
      if (signedInUser && signedInUser.email.toLowerCase() === superAdminEmail) {
        await promote(signedInUser.id);
      }
    }
  });

  return { before, after };
}

/** Never throws: the caller must not learn whether the address exists, so a failed send is only logged. */
async function sendResetEmail(sender: EmailSender, to: string, message: Omit<EmailMessage, 'to'>) {
  try {
    await sender.send({ to, ...message });
  } catch (error) {
    log.error('auth.reset_email_failed', { error });
  }
}

// Built per request: Workers only expose bindings inside the request scope. `origin` is the
// request's: the web app and the API share it, and Cloudflare only routes hostnames bound to this Worker.
export function createAuth(
  env: CloudflareBindings & EmailEnv & AccessEnv,
  origin: string,
  database: BetterAuthOptions['database'],
  onGuestLink?: OnGuestLink,
  /** Instance-level registration, demo, invite, and super_admin access hooks. */
  access?: AuthAccessControl,
  /** This request's `waitUntil`. Without one (tests, Node) the reset email is sent before the answer. */
  waitUntil?: WaitUntil,
  /** Run when a password is replaced. Without one (tests, the CLI) the pushes stay as they are. */
  dropPushDevices: DropPushDevices = async () => {},
  /** The failed sign-ins of each account. Without one (tests, the CLI) only the limit per IP applies. */
  signInLimit?: SignInLimit,
) {
  const sender = emailSenderFrom(env);
  const { readResetOwner, databaseHooks } = createPasswordDisconnect(dropPushDevices);
  const hooks = createHooks(
    origin,
    inviteCodeFrom(env),
    superAdminEmailFrom(env),
    readResetOwner,
    sender !== null,
    access,
    signInLimit,
  );
  const shared = sharedAuthOptions(env.BETTER_AUTH_SECRET, origin, database);
  return betterAuth({
    ...shared,
    emailAndPassword: {
      ...shared.emailAndPassword,
      // Runs once the new password is saved.
      onPasswordReset: async ({ user }) => signInLimit?.clear(user),
      // Without a sender there is no email, so password reset stays off.
      ...(sender && {
        sendResetPassword: async ({ user, url }, request) => {
          const locale = resolveLocale(request?.headers.get('accept-language'));
          const task = sendResetEmail(sender, user.email, passwordResetMessage(locale, url));
          // Only an existing account gets here, so waiting would show it in the time of the answer.
          // Not `advanced.backgroundTasks`: that handler also defers Better Auth's own work, such as
          // revoking an agent's tokens on sign-out, which must be done when the answer arrives.
          if (!waitUntil) return task;
          waitUntil(task);
        },
      }),
    },
    hooks,
    databaseHooks,
    plugins: [
      jwt(),
      ...userPlugins(onGuestLink),
      mcp({
        loginPage: `${origin}/sign-in`,
        consentPage: `${origin}/consent`,
        resource: mcpResource(origin),
        scopes: ['openid', 'profile', 'email', 'offline_access', ...MCP_SCOPES],
        // shortcut: DCR instead of CIMD because @better-auth/cimd ships only a Node transport;
        // switch to cimd() once a Workers-safe fetchClientMetadataResource exists.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: 'infer',
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
