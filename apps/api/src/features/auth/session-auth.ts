import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { sharedAuthOptions, userPlugins } from './auth-options.ts';

/**
 * Better Auth with only what reading a session needs: `session` and `user`, two reads. The full
 * instance (`createAuth`) also reads `oauth_resource` when it is created and `jwks` on each session
 * read, so REST routes never build it. Built per request too, for the reason `createAuth` is.
 */
export function createSessionAuth(
  env: Pick<CloudflareBindings, 'BETTER_AUTH_SECRET'>,
  origin: string,
  database: BetterAuthOptions['database'],
) {
  const auth = betterAuth({
    ...sharedAuthOptions(env.BETTER_AUTH_SECRET, origin, database),
    plugins: [...userPlugins()],
    databaseHooks: {
      session: {
        delete: {
          // Reading an expired session deletes its row, and the OAuth provider revokes the agent tokens
          // bound to that session in its own delete hook, which this instance does not have. Deleting
          // here would clear their `session_id` and leave them unrevoked; while the expired row stays,
          // the provider refuses them when they are used. The session itself is refused either way.
          before: async () => false,
        },
      },
    },
  });
  // Only the session read: signing in, signing out and the rest belong to the full instance.
  return { handler: auth.handler, $context: auth.$context, api: { getSession: auth.api.getSession } };
}

export type SessionAuth = ReturnType<typeof createSessionAuth>;

/**
 * The session of a data request, never renewed: a renewal moves the row and sends a new cookie, and a
 * guard's answer does not carry that cookie, so the browser's would expire first. The web asks for
 * `/api/auth/get-session` when it opens, navigates and comes back to the foreground, and that renews both.
 */
export const readSession = (auth: SessionAuth, headers: Headers) =>
  auth.api.getSession({ headers, query: { disableRefresh: true } });
