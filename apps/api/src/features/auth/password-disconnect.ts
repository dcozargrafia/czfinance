import type { BetterAuthOptions } from 'better-auth';

type AccountUpdateHooks = NonNullable<
  NonNullable<NonNullable<BetterAuthOptions['databaseHooks']>['account']>['update']
>;
type EndpointContext = NonNullable<Parameters<NonNullable<AccountUpdateHooks['before']>>[1]>;

export const CHANGE_PASSWORD_PATH = '/change-password';
export const RESET_PASSWORD_PATH = '/reset-password';
const ADMIN_SET_PASSWORD_PATH = '/admin/set-user-password';

/** The key Better Auth stores a reset link under, until the reset consumes it. */
const resetLinkKey = (token: string) => `reset-password:${token}`;

/**
 * Deletes what lets a user's agents in. The consent goes first: `/mcp` refuses every token without
 * one, already issued JWTs included. The refresh tokens are deleted and not marked as revoked,
 * because the MCP plugin answers a rotated one again for 30 seconds.
 */
async function disconnectAgents({ context }: EndpointContext, userId: string) {
  for (const model of ['oauthConsent', 'oauthRefreshToken', 'oauthAccessToken']) {
    await context.adapter.deleteMany({ model, where: [{ field: 'userId', value: userId }] });
  }
}

/**
 * Better Auth closes them too in two of the routes, but on a reset only once the password is saved,
 * and `/admin/set-user-password` leaves them open.
 */
async function closeOtherSessions({ context, path }: EndpointContext, userId: string) {
  // A reset has no device in use: whoever opens the link proves the email, not the session.
  const tokenInUse = path === RESET_PASSWORD_PATH ? '' : (context.session?.session.token ?? '');
  await context.adapter.deleteMany({
    model: 'session',
    where: [
      { field: 'userId', value: userId },
      // An admin who sets their own password keeps the device in use, as in Settings.
      { field: 'token', operator: 'ne', value: tokenInUse },
    ],
  });
}

/** Deletes the push subscriptions of a user. The adapter of Better Auth does not know that table. */
export type DropPushDevices = (userId: string) => Promise<void>;

/**
 * The rule that a new password disconnects everything but the device in use, agents and pushes included.
 *
 * It hangs from the write of the password, so it runs only once Better Auth has accepted the current
 * password or the reset link. D1 gives Better Auth no transaction, hence the order: all of it goes
 * before the password is saved, and a failure there keeps the old one. The sessions go first, so that
 * no other device can subscribe to pushes again. A push subscription is not tied to a session, so they
 * all go, and the device in use sends its own again when it reads its new session (`usePushUpdates`).
 */
export function createPasswordDisconnect(dropPushDevices: DropPushDevices) {
  // The hook on the write is not told whose account it is, and by then the reset link is consumed.
  let resetOwnerId: string | null = null;

  const ownerOf = (ctx: EndpointContext | null): string | null => {
    let ownerId: unknown = null;
    if (ctx?.path === CHANGE_PASSWORD_PATH) ownerId = ctx.context.session?.user.id;
    if (ctx?.path === ADMIN_SET_PASSWORD_PATH) ownerId = ctx.body?.userId;
    if (ctx?.path === RESET_PASSWORD_PATH) ownerId = resetOwnerId;
    return typeof ownerId === 'string' && ownerId !== '' ? ownerId : null;
  };

  /** Call it before a reset runs. */
  async function readResetOwner(ctx: EndpointContext) {
    const token: unknown = ctx.body?.token || ctx.query?.token;
    const link =
      typeof token === 'string' && token !== ''
        ? await ctx.context.internalAdapter.findVerificationValue(resetLinkKey(token))
        : null;
    resetOwnerId = link?.value ?? null;
  }

  const update: AccountUpdateHooks = {
    before: async (account, ctx) => {
      if (!account.password) return;
      const ownerId = ownerOf(ctx);
      // Better to refuse the password than to save it with something still connected.
      if (!ctx || !ownerId) throw new Error('password write with no known owner');
      await closeOtherSessions(ctx, ownerId);
      await disconnectAgents(ctx, ownerId);
      await dropPushDevices(ownerId);
    },
    // Again, for an agent that was renewing its token meanwhile or a device that was subscribing. After an update of several rows
    // Better Auth passes their count and not the account, so the path tells what was written.
    after: async (_account, ctx) => {
      const ownerId = ownerOf(ctx);
      if (!ctx || !ownerId) return;
      const results = await Promise.allSettled([disconnectAgents(ctx, ownerId), dropPushDevices(ownerId)]);
      for (const result of results) {
        // The password is saved and all of it went before: failing now would say it was not.
        if (result.status === 'rejected') console.error('second disconnect failed', result.reason);
      }
    },
  };

  return { readResetOwner, databaseHooks: { account: { update } } };
}
