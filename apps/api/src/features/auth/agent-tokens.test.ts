import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';

const ORIGIN = 'https://app.test';
const REDIRECT_URI = 'https://agent.test/callback';
const VERIFIER = 'v'.repeat(50);

type Tokens = { access_token: string; refresh_token?: string };

/** A signed-in user and an agent it authorized, through the real OAuth endpoints. */
async function setup() {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();

  const postJson = (path: string, body: object, as = cookie) =>
    app.request(path, {
      method: 'POST',
      headers: { cookie: as, origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const registered = await postJson('/api/auth/oauth2/register', {
    client_name: 'Agent',
    redirect_uris: [REDIRECT_URI],
    token_endpoint_auth_method: 'client_secret_post',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  });
  const { client_id, client_secret } = (await registered.json()) as { client_id: string; client_secret: string };

  /** What the agent itself sends: a form with its credentials and no cookie. */
  const agentPost = (path: string, fields: Record<string, string>) =>
    app.request(`/api/auth/oauth2/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id, client_secret, ...fields }).toString(),
    });

  /** Authorize, consent and exchange the code. With no `resource` the access token is opaque. */
  async function authorize(scope: string, resource?: string): Promise<Tokens> {
    const query = new URLSearchParams({
      client_id,
      scope,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      state: 'state',
      code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
      code_challenge_method: 'S256',
      ...(resource && { resource }),
    });
    const authorized = await app.request(`/api/auth/oauth2/authorize?${query}`, { headers: { cookie } });
    let next = new URL(authorized.headers.get('location')!, ORIGIN);
    // The user is asked once per agent and scope; after that the code comes back at once.
    if (next.pathname === '/consent') {
      const consent = await postJson('/api/auth/oauth2/consent', { accept: true, oauth_query: next.search.slice(1) });
      next = new URL(((await consent.json()) as { url: string }).url);
    }
    const token = await agentPost('token', {
      grant_type: 'authorization_code',
      code: next.searchParams.get('code')!,
      redirect_uri: REDIRECT_URI,
      code_verifier: VERIFIER,
      ...(resource && { resource }),
    });
    assert.equal(token.status, 200);
    return (await token.json()) as Tokens;
  }

  const refresh = (tokens: Tokens, resource?: string) =>
    agentPost('token', {
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token!,
      ...(resource && { resource }),
    });
  const isActive = async (token: string) => {
    const response = await agentPost('introspect', { token });
    assert.equal(response.status, 200);
    return ((await response.json()) as { active: boolean }).active;
  };
  return { app, userId, cookie, postJson, authorize, refresh, isActive };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** How a session ends, and how the browser finds out: each reads it through a different route. */
const ENDINGS: Record<string, (setup: Setup) => Promise<void>> = {
  'an expired session read by a REST route': async ({ app, cookie }) => {
    app.sqlite.exec('UPDATE session SET expires_at = 1000');
    assert.equal((await app.request('/api/categories', { headers: { cookie } })).status, 401);
  },
  'an expired session read by get-session': async ({ app, cookie }) => {
    app.sqlite.exec('UPDATE session SET expires_at = 1000');
    const response = await app.request('/api/auth/get-session', { headers: { cookie } });
    assert.equal(await response.json(), null);
  },
  'signing out': async ({ postJson }) => {
    assert.equal((await postJson('/api/auth/sign-out', {})).status, 200);
  },
  'a ban': async ({ app, userId, postJson }) => {
    const admin = await app.signUp('admin@example.com');
    app.sqlite.prepare(`UPDATE user SET role = 'super_admin' WHERE id = ?`).run(admin.userId);
    assert.equal((await postJson('/api/auth/admin/ban-user', { userId }, admin.cookie)).status, 200);
  },
};

for (const [name, end] of Object.entries(ENDINGS)) {
  test(`${name} ends the agent tokens bound to it, and leaves the offline_access ones`, async () => {
    const context = await setup();
    const { app, authorize, refresh, isActive } = context;
    const bound = await authorize('offline_access finance:read');
    // Better Auth issues a refresh token only with offline_access; its rules still cover one without.
    app.sqlite.exec(`UPDATE oauth_refresh_token SET scopes = '["finance:read"]'`);
    const offline = await authorize('offline_access finance:read');
    assert.equal(await isActive(bound.access_token), true);
    assert.equal(await isActive(bound.refresh_token!), true);

    await end(context);

    assert.equal(await isActive(bound.access_token), false);
    assert.equal(await isActive(offline.access_token), false);
    assert.equal(await isActive(bound.refresh_token!), false);
    assert.equal((await refresh(bound)).status, 400);
    assert.equal((await refresh(offline)).status, 200);
  });
}

const MCP_RESOURCE = `${ORIGIN}/mcp`;

const listTools = (app: Setup['app'], accessToken?: string) =>
  app.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(accessToken && { authorization: `Bearer ${accessToken}` }),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });

test('an authorized agent reaches the tools at /mcp', async () => {
  const { app, authorize } = await setup();
  const { access_token } = await authorize('offline_access finance:read finance:write', MCP_RESOURCE);

  assert.equal((await listTools(app)).status, 401);
  const response = await listTools(app, access_token);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /create_transaction/);
});

test('/mcp follows the ban of the user, for the token it had and for a renewed one', async () => {
  const { app, userId, postJson, authorize, refresh } = await setup();
  const admin = await app.signUp('admin@example.com');
  app.sqlite.prepare(`UPDATE user SET role = 'super_admin' WHERE id = ?`).run(admin.userId);
  const administer = async (action: string, body: object = {}) =>
    assert.equal((await postJson(`/api/auth/admin/${action}`, { userId, ...body }, admin.cookie)).status, 200);
  const before = await authorize('offline_access finance:read finance:write', MCP_RESOURCE);
  assert.equal((await listTools(app, before.access_token)).status, 200);

  await administer('ban-user');
  const renewal = await refresh(before, MCP_RESOURCE);
  assert.equal(renewal.status, 200);
  const renewed = (await renewal.json()) as Tokens;
  for (const token of [before.access_token, renewed.access_token]) {
    const denied = await listTools(app, token);
    assert.equal(denied.status, 403);
    assert.equal(((await denied.json()) as { error: string }).error, 'forbidden');
  }

  await administer('unban-user');
  assert.equal((await listTools(app, renewed.access_token)).status, 200);

  await administer('ban-user', { banExpiresIn: 3600 });
  assert.equal((await listTools(app, renewed.access_token)).status, 403);
  app.sqlite.prepare('UPDATE user SET ban_expires = ? WHERE id = ?').run(Date.now() - 1000, userId);
  assert.equal((await listTools(app, renewed.access_token)).status, 200);
  // The web agrees: the same expired ban lets the user sign in.
  const signIn = await postJson('/api/auth/sign-in/email', { email: 'ana@example.com', password: 'password123' }, '');
  assert.equal(signIn.status, 200);
});
