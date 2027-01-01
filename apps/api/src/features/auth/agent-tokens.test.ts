import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listTools, MCP_RESOURCE, setupAgent, type AgentSetup, type Tokens } from '../../test/agent.ts';

/** How a session ends, and how the browser finds out: each reads it through a different route. */
const ENDINGS: Record<string, (setup: AgentSetup) => Promise<void>> = {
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
    const context = await setupAgent();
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

test('an authorized agent reaches the tools at /mcp', async () => {
  const { app, authorize } = await setupAgent();
  const { access_token } = await authorize('offline_access finance:read finance:write', MCP_RESOURCE);

  assert.equal((await listTools(app)).status, 401);
  const response = await listTools(app, access_token);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /create_transaction/);
});

test('/mcp follows the ban of the user, for the token it had and for a renewed one', async () => {
  const { app, userId, postJson, authorize, refresh } = await setupAgent();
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
  const signIn = await postJson('/api/auth/sign-in/email', { email: 'ana@example.com', password: 'password1234' }, '');
  assert.equal(signIn.status, 200);
});
