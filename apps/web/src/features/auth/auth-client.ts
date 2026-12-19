import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { createAuthClient } from 'better-auth/react';
import { adminClient, anonymousClient } from 'better-auth/client/plugins';
import { adminAc, userAc } from 'better-auth/plugins/admin/access';

// oauthProviderClient forwards the signed OAuth query on sign-in/consent so an agent's
// authorization flow resumes automatically after the user signs in. No baseURL: the API shares this origin.
// anonymousClient adds signIn.anonymous: a guest, a user with no email the person owns.
// adminClient adds `user.role` to the session and the `admin.*` user endpoints the administration page uses;
// its roles mirror the server's admin() plugin in apps/api/src/features/auth/auth.ts.
export const authClient = createAuthClient({
  // Fail visibly instead of leaving the form waiting forever when the API is down or stuck.
  fetchOptions: { timeout: 15_000 },
  plugins: [oauthProviderClient(), anonymousClient(), adminClient({ roles: { super_admin: adminAc, user: userAc } })],
});

/** The role that runs this server: registration, invites and users. */
export const SUPER_ADMIN = 'super_admin';

/** True when a query string carries an MCP client's OAuth authorization request. */
export const isOAuthSearch = (search: string) => new URLSearchParams(search).has('sig');

/** True while this page is part of an MCP client's OAuth authorization flow. */
export const isOAuthFlow = () => typeof window !== 'undefined' && isOAuthSearch(window.location.search);
