import { isAPIError, type APIError, type createAuthMiddleware } from 'better-auth/api';
import { log, safePath } from '../../shared/log.ts';
import { CHANGE_PASSWORD_PATH } from './password-disconnect.ts';

/**
 * The access log: who could not get in, and who changed what somebody may do. An event names a user by
 * id and never by email, so an address with no account is only `userId: null`.
 */

export const SIGN_IN_PATH = '/sign-in/email';

type AuthHookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/** What a password was asked for, apart from signing in. */
export type PasswordCheckAction = 'change_password' | 'delete_account' | 'start_over';

type PasswordCheckEvent = { requestId?: string; userId?: string; action: PasswordCheckAction };

export const logPasswordCheckFailed = (event: PasswordCheckEvent) => log.info('auth.password_check_failed', event);

type LimitEvent = { requestId?: string; path: string; userId?: string | null };

/** One line per refused request. */
export const logLimitReached = ({ path, ...event }: LimitEvent) =>
  log.info('auth.limit_reached', { ...event, path: safePath(path) });

/** Only Better Auth's own limiter sends it. */
const LIMITER_HEADER = 'X-Retry-After';

/**
 * What only the final answer tells: Better Auth's limiter refuses before any hook runs. A limit of ours
 * answers 429 too, and has already written its line, with the user.
 */
export function logAuthResponse(response: Response, request: { requestId: string; path: string }) {
  if (response.status === 429 && response.headers.has(LIMITER_HEADER)) logLimitReached(request);
  // Better Auth answers these itself, so `onError` never sees them.
  if (response.status >= 500) {
    log.error('auth.failed_response', { ...request, path: safePath(request.path), status: response.status });
  }
}

export const requestIdOf = (ctx: AuthHookContext) => ctx.request?.headers.get('cf-ray') ?? undefined;

/** The first super_admin is made by the instance itself, so nobody is the actor. */
export const logFirstSuperAdmin = (ctx: AuthHookContext, targetId: string) =>
  log.info('auth.role_changed', { requestId: requestIdOf(ctx), actorId: null, targetId, role: 'super_admin' });

/** The account an email belongs to. The answer is already decided, so a failed read only loses the id. */
async function findUserId(ctx: AuthHookContext): Promise<string | null> {
  const email: unknown = ctx.body?.email;
  if (typeof email !== 'string') return null;
  try {
    const found = await ctx.context.internalAdapter.findUserByEmail(email);
    return found?.user.id ?? null;
  } catch (error) {
    log.error('auth.event_user_unread', { requestId: requestIdOf(ctx), error });
    return null;
  }
}

/** The account is read whether it exists or not, so both answers take the same time. */
export async function logSignInLimitReached(ctx: AuthHookContext) {
  const path = ctx.request ? new URL(ctx.request.url).pathname : ctx.path;
  logLimitReached({ requestId: requestIdOf(ctx), path, userId: await findUserId(ctx) });
}

async function logRefusal(ctx: AuthHookContext, { statusCode, body }: APIError) {
  const requestId = requestIdOf(ctx);
  const code = body?.code;
  // A malformed request (400) checked no password.
  if (ctx.path === SIGN_IN_PATH && statusCode !== 400) {
    // Read whether the account exists or not, so both answers take the same time.
    log.info('auth.sign_in_failed', { requestId, reason: code, userId: await findUserId(ctx) });
  }
  if (ctx.path === CHANGE_PASSWORD_PATH && code === 'INVALID_PASSWORD') {
    logPasswordCheckFailed({ requestId, userId: ctx.context.session?.user.id, action: 'change_password' });
  }
}

function logAdminChange(ctx: AuthHookContext) {
  const event = { requestId: requestIdOf(ctx), actorId: ctx.context.session?.user.id, targetId: ctx.body?.userId };
  if (ctx.path === '/admin/set-role') log.info('auth.role_changed', { ...event, role: ctx.body?.role });
  if (ctx.path === '/admin/ban-user') {
    // Without the reason, which is text an admin typed.
    log.info('auth.user_banned', { ...event, expiresInSeconds: ctx.body?.banExpiresIn ?? null });
  }
  if (ctx.path === '/admin/unban-user') log.info('auth.user_unbanned', event);
}

/** Runs after every Better Auth endpoint, whether it answered or refused. */
export async function logAuthEvent(ctx: AuthHookContext) {
  const returned: unknown = ctx.context.returned;
  if (isAPIError(returned)) await logRefusal(ctx, returned);
  else logAdminChange(ctx);
}
