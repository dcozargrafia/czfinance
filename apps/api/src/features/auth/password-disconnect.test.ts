import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { listTools, MCP_RESOURCE, setupAgent, type AgentSetup, type Tokens } from '../../test/agent.ts';
import { createTestApp } from '../../test/app.ts';

const { createAuth } = await import('./auth.ts');
const { drizzleAdapter } = await import('better-auth/adapters/drizzle');
const { schema } = await import('../../db.ts');

const EMAIL = 'ana@example.com';
const OLD_PASSWORD = 'password123';
const NEW_PASSWORD = 'another-password456';
const SCOPE = 'offline_access finance:read finance:write';

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');

const signIn = ({ postJson }: AgentSetup, password: string) =>
  postJson('/api/auth/sign-in/email', { email: EMAIL, password }, '');

const isSignedIn = async ({ app }: AgentSetup, cookie: string) =>
  (await app.request('/api/categories', { headers: { cookie } })).status === 200;

const setup = () => setupAgent(createTestApp({ EMAIL_FROM: 'no-reply@app.test', RESEND_API_KEY: 'test-key' }));

/** What the API gets when somebody asks for a new password in Settings; it does not ask to close anything. */
const change = async ({ postJson }: AgentSetup, currentPassword = OLD_PASSWORD) =>
  postJson('/api/auth/change-password', {
    currentPassword,
    newPassword: NEW_PASSWORD,
    confirmPassword: NEW_PASSWORD,
  });

async function reset({ postJson }: AgentSetup, t: TestContext) {
  let email = '';
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    email = String(init.body);
    return new Response('{}');
  });
  assert.equal((await postJson('/api/auth/request-password-reset', { email: EMAIL }, '')).status, 200);
  fetchMock.mock.restore();
  const token = /reset-password\/([\w-]+)/.exec(email)?.[1];
  return postJson('/api/auth/reset-password', { token, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }, '');
}

async function signUpAdmin({ app }: AgentSetup) {
  const admin = await app.signUp('admin@example.com');
  app.sqlite.prepare(`UPDATE user SET role = 'super_admin' WHERE id = ?`).run(admin.userId);
  return admin;
}

async function setByAdmin(context: AgentSetup) {
  const admin = await signUpAdmin(context);
  const body = { userId: context.userId, newPassword: NEW_PASSWORD };
  return context.postJson('/api/auth/admin/set-user-password', body, admin.cookie);
}

const WAYS: Record<string, { run: (context: AgentSetup, t: TestContext) => Promise<Response>; keepsDevice: boolean }> =
  {
    'a password change': { run: (context) => change(context), keepsDevice: true },
    'a password reset': { run: reset, keepsDevice: false },
    'a password set by an admin': { run: setByAdmin, keepsDevice: false },
  };

/** Every token in the database that belongs to the user, and the consents. */
const storedAccess = ({ app, userId }: AgentSetup) =>
  ['oauth_consent', 'oauth_refresh_token', 'oauth_access_token'].map(
    (table) => app.sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE user_id = ?`).get(userId)!.count,
  );

for (const [name, { run, keepsDevice }] of Object.entries(WAYS)) {
  test(`${name} disconnects the agents and the other devices at once`, async (t) => {
    const context = await setup();
    const { app, cookie, requestAuthorization, authorize, refresh, isActive } = context;
    const otherDevice = cookieOf(await signIn(context, OLD_PASSWORD));
    const jwt = await authorize(SCOPE, MCP_RESOURCE);
    const opaque = await authorize(SCOPE);
    const neighbour = await setupAgent(app, 'luis@example.com');
    const neighbourTokens = await neighbour.authorize(SCOPE, MCP_RESOURCE);
    assert.equal((await listTools(app, jwt.access_token)).status, 200);
    assert.equal(await isActive(opaque.access_token), true);

    const response = await run(context, t);
    assert.equal(response.status, 200, await response.clone().text());

    const refused = await listTools(app, jwt.access_token);
    assert.equal(refused.status, 401);
    // What makes the client ask for authorization again.
    assert.match(refused.headers.get('www-authenticate')!, /error="invalid_token".*resource_metadata="https:/);
    for (const tokens of [jwt, opaque]) assert.equal((await refresh(tokens)).status, 400);
    assert.equal(await isActive(opaque.access_token), false);
    assert.deepEqual(storedAccess(context), [0, 0, 0]);

    assert.equal(await isSignedIn(context, cookie), false);
    assert.equal(await isSignedIn(context, otherDevice), false);
    if (keepsDevice) assert.equal(await isSignedIn(context, cookieOf(response)), true);

    assert.equal((await listTools(app, neighbourTokens.access_token)).status, 200);
    assert.equal((await neighbour.refresh(neighbourTokens, MCP_RESOURCE)).status, 200);
    assert.equal(await isSignedIn(neighbour, neighbour.cookie), true);

    assert.equal((await signIn(context, OLD_PASSWORD)).status, 401);
    const device = cookieOf(await signIn(context, NEW_PASSWORD));
    assert.equal((await requestAuthorization(SCOPE, MCP_RESOURCE, device)).pathname, '/consent');
    const again = await authorize(SCOPE, MCP_RESOURCE, device);
    assert.equal((await listTools(app, again.access_token)).status, 200);
    assert.equal((await refresh(again, MCP_RESOURCE)).status, 200);
    assert.equal((await refresh(jwt, MCP_RESOURCE)).status, 400);
  });
}

test('a token from before the new password stays out once the agent is authorized again', async () => {
  const context = await setup();
  const { app, authorize } = context;
  const before = await authorize(SCOPE, MCP_RESOURCE);
  const changed = await change(context);
  const again = await authorize(SCOPE, MCP_RESOURCE, cookieOf(changed));
  // The test takes less than a second, so the consent is moved to when a person would give it.
  const { iat } = JSON.parse(Buffer.from(before.access_token.split('.')[1]!, 'base64url').toString()) as {
    iat: number;
  };
  assert.equal((await listTools(app, again.access_token)).status, 200);
  app.sqlite.prepare('UPDATE oauth_consent SET created_at = ?').run((iat + 1) * 1000);
  assert.equal((await listTools(app, before.access_token)).status, 401);
});

test('a refused password disconnects nobody', async () => {
  const context = await setup();
  const { app, cookie, postJson, authorize, refresh } = context;
  const tokens = await authorize(SCOPE, MCP_RESOURCE);
  const passwords = { newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };

  assert.equal((await change(context, 'not-the-password')).status, 400);
  assert.equal((await postJson('/api/auth/reset-password', { token: 'made-up', ...passwords }, '')).status, 400);
  // The first account of an instance is its admin; the second one is nobody.
  const stranger = await app.signUp('luis@example.com');
  const byStranger = { userId: context.userId, newPassword: NEW_PASSWORD };
  const refused = await postJson('/api/auth/admin/set-user-password', byStranger, stranger.cookie);
  assert.equal(refused.status, 403);

  assert.equal(await isSignedIn(context, cookie), true);
  assert.equal((await listTools(app, tokens.access_token)).status, 200);
  assert.equal((await refresh(tokens, MCP_RESOURCE)).status, 200);
});

for (const [name, { run }] of Object.entries(WAYS)) {
  test(`${name} is not saved when the agents cannot be disconnected`, async (t) => {
    const context = await setup();
    await context.authorize(SCOPE, MCP_RESOURCE);
    context.app.sqlite.exec(`
      CREATE TRIGGER keep_tokens BEFORE DELETE ON oauth_refresh_token BEGIN SELECT RAISE(ABORT, 'no'); END;
    `);
    t.mock.method(console, 'error', () => {});

    assert.equal((await run(context, t)).status, 500);

    assert.equal((await signIn(context, NEW_PASSWORD)).status, 401);
    assert.equal((await signIn(context, OLD_PASSWORD)).status, 200);
  });
}

/** An agent whose renewal was running: its new refresh token lands right after the password is saved. */
const RENEWAL_IN_FLIGHT = `
  CREATE TRIGGER renewal AFTER UPDATE OF password ON account BEGIN
    INSERT INTO oauth_refresh_token (id, token, client_id, user_id, expires_at, created_at, scopes)
    SELECT 'late', 'late', client_id, NEW.user_id, 9999999999999, 1, '[]' FROM oauth_client LIMIT 1;
  END;
`;

for (const [name, { run }] of Object.entries(WAYS)) {
  test(`${name} also ends a renewal that was running meanwhile`, async (t) => {
    const context = await setup();
    await context.authorize(SCOPE, MCP_RESOURCE);
    context.app.sqlite.exec(RENEWAL_IN_FLIGHT);

    assert.equal((await run(context, t)).status, 200);
    assert.deepEqual(storedAccess(context), [0, 0, 0]);
  });
}

test('a failure after the password is saved is logged, and the user is told it was saved', async (t) => {
  const context = await setup();
  context.app.sqlite.exec(`
    ${RENEWAL_IN_FLIGHT}
    CREATE TRIGGER keep_late BEFORE DELETE ON oauth_refresh_token WHEN OLD.id = 'late'
    BEGIN SELECT RAISE(ABORT, 'no'); END;
  `);
  const log = t.mock.method(console, 'error', () => {});

  assert.equal((await change(context)).status, 200);

  assert.ok(log.mock.calls.some(({ arguments: [message] }) => /second disconnect/.test(String(message))));
  assert.equal((await signIn(context, NEW_PASSWORD)).status, 200);
});

test('an update of the account without a password disconnects nobody, and one with no known owner is refused', async () => {
  const { app, authorize } = await setup();
  const tokens = await authorize(SCOPE, MCP_RESOURCE);
  const auth = createAuth(app.env, 'https://app.test', drizzleAdapter(app.db, { provider: 'sqlite', schema }));
  const { internalAdapter } = await auth.$context;
  const account = app.sqlite.prepare('SELECT id, password FROM account').get()!;

  await internalAdapter.updateAccount(String(account.id), { scope: 'email' });
  assert.equal(app.sqlite.prepare('SELECT scope FROM account').get()!.scope, 'email');
  assert.equal((await listTools(app, tokens.access_token)).status, 200);

  await assert.rejects(internalAdapter.updateAccount(String(account.id), { password: 'hash' }), /no known owner/);
  assert.equal(app.sqlite.prepare('SELECT password FROM account').get()!.password, account.password);
});

test('an admin who sets their own password keeps the device in use', async () => {
  const context = await setup();
  const admin = await signUpAdmin(context);
  const credentials = { email: 'admin@example.com', password: OLD_PASSWORD };
  const otherDevice = cookieOf(await context.postJson('/api/auth/sign-in/email', credentials, ''));
  const body = { userId: admin.userId, newPassword: NEW_PASSWORD };

  assert.equal((await context.postJson('/api/auth/admin/set-user-password', body, admin.cookie)).status, 200);

  assert.equal(await isSignedIn(context, admin.cookie), true);
  assert.equal(await isSignedIn(context, otherDevice), false);
  assert.equal(await isSignedIn(context, context.cookie), true);
});

test('granting an agent more scopes keeps the tokens it had', async () => {
  const { app, authorize, refresh } = await setup();
  const narrow = await authorize(SCOPE, MCP_RESOURCE);
  // An hour ago, so that an update that moved the date would leave the first token out.
  app.sqlite.exec('UPDATE oauth_consent SET created_at = created_at - 3600000');
  const wide = await authorize(`openid ${SCOPE}`, MCP_RESOURCE);

  const consents = app.sqlite.prepare('SELECT created_at, updated_at, scopes FROM oauth_consent').all();
  assert.equal(consents.length, 1);
  assert.match(String(consents[0]!.scopes), /openid/);
  assert.ok(Number(consents[0]!.created_at) < Number(consents[0]!.updated_at));
  for (const tokens of [narrow, wide]) assert.equal((await listTools(app, tokens.access_token)).status, 200);
  assert.equal((await refresh(narrow, MCP_RESOURCE)).status, 200);
});

test('an agent connected long ago keeps entering, with its token and with a renewed one', async () => {
  const { app, authorize, refresh, postJson } = await setup();
  const tokens = await authorize(SCOPE, MCP_RESOURCE);
  // What production holds: rows Better Auth wrote weeks before this rule, and a session long gone.
  app.sqlite.exec(`
    UPDATE oauth_consent SET created_at = created_at - 2000000000, updated_at = updated_at - 2000000000;
    UPDATE oauth_refresh_token SET created_at = created_at - 2000000000;
  `);
  await postJson('/api/auth/sign-out', {});

  assert.equal((await listTools(app, tokens.access_token)).status, 200);
  const renewed = (await (await refresh(tokens, MCP_RESOURCE)).json()) as Tokens;
  assert.equal((await listTools(app, renewed.access_token)).status, 200);
});

const endpointOf = (device: string) => `https://push.example.com/${device}`;

const subscribe = ({ app }: AgentSetup, cookie: string, device: string) =>
  app.request('/api/push-subscriptions', {
    method: 'PUT',
    headers: { cookie, origin: 'https://app.test', 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: endpointOf(device), p256dh: 'key', auth: 'secret' }),
  });

const pushDevices = ({ app }: AgentSetup, userId: string) =>
  app.sqlite
    .prepare('SELECT endpoint FROM push_subscription WHERE user_id = ? ORDER BY endpoint')
    .all(userId)
    .map((row) => row.endpoint);

for (const [name, { run, keepsDevice }] of Object.entries(WAYS)) {
  test(`${name} stops the pushes, and only a signed-in device gets them again`, async (t) => {
    const context = await setup();
    const { app, cookie, userId } = context;
    const otherDevice = cookieOf(await signIn(context, OLD_PASSWORD));
    const neighbour = await app.signUp('luis@example.com');
    for (const [as, device] of [
      [cookie, 'in-use'],
      [otherDevice, 'other'],
      [neighbour.cookie, 'neighbour'],
    ] as const)
      assert.equal((await subscribe(context, as, device)).status, 200);

    const response = await run(context, t);
    assert.equal(response.status, 200);

    assert.deepEqual(pushDevices(context, userId), []);
    assert.deepEqual(pushDevices(context, neighbour.userId), [endpointOf('neighbour')]);
    for (const as of [cookie, otherDevice]) assert.equal((await subscribe(context, as, 'other')).status, 401);

    const device = keepsDevice ? cookieOf(response) : cookieOf(await signIn(context, NEW_PASSWORD));
    assert.equal((await subscribe(context, device, 'in-use')).status, 200);
    assert.deepEqual(pushDevices(context, userId), [endpointOf('in-use')]);
  });

  test(`${name} is not saved when the pushes cannot be stopped`, async (t) => {
    const context = await setup();
    await subscribe(context, context.cookie, 'in-use');
    context.app.sqlite.exec(`
      CREATE TRIGGER keep_push BEFORE DELETE ON push_subscription BEGIN SELECT RAISE(ABORT, 'no'); END;
    `);
    t.mock.method(console, 'error', () => {});

    assert.equal((await run(context, t)).status, 500);
    assert.equal((await signIn(context, NEW_PASSWORD)).status, 401);
    assert.equal((await signIn(context, OLD_PASSWORD)).status, 200);
  });

  test(`${name} closes the other sessions before it is saved, and drops a device that was subscribing`, async (t) => {
    const context = await setup();
    await signIn(context, OLD_PASSWORD);
    // How many sessions were open as the password was written, and a subscription landing right after.
    context.app.sqlite.exec(`
      CREATE TABLE open_sessions (count INTEGER);
      CREATE TRIGGER late_push AFTER UPDATE OF password ON account BEGIN
        INSERT INTO open_sessions SELECT COUNT(*) FROM session WHERE user_id = NEW.user_id;
        INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, created_at)
        VALUES ('late', NEW.user_id, 'https://push.example.com/late', 'k', 'a', 1);
      END;
    `);

    assert.equal((await run(context, t)).status, 200);
    assert.equal(context.app.sqlite.prepare('SELECT count FROM open_sessions').get()!.count, 0);
    assert.deepEqual(pushDevices(context, context.userId), []);
  });
}

test('a refused password stops no pushes', async () => {
  const context = await setup();
  await subscribe(context, context.cookie, 'in-use');
  const passwords = { newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };

  assert.equal((await change(context, 'not-the-password')).status, 400);
  const byLink = await context.postJson('/api/auth/reset-password', { token: 'made-up', ...passwords }, '');
  assert.equal(byLink.status, 400);

  assert.deepEqual(pushDevices(context, context.userId), [endpointOf('in-use')]);
});

test('a reset opened in a signed-in browser closes that session too', async (t) => {
  const context = await setup();
  const { cookie, postJson } = context;
  const asSignedIn = { ...context, postJson: (path: string, body: object) => postJson(path, body, cookie) };

  assert.equal((await reset(asSignedIn, t)).status, 200);
  assert.equal(await isSignedIn(context, cookie), false);
});

test('pushes that cannot be stopped after the password is saved are logged, and the user is told it was saved', async (t) => {
  const context = await setup();
  context.app.sqlite.exec(`
    CREATE TRIGGER late_push AFTER UPDATE OF password ON account BEGIN
      INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, created_at)
      VALUES ('late', NEW.user_id, 'https://push.example.com/late', 'k', 'a', 1);
    END;
    CREATE TRIGGER keep_late BEFORE DELETE ON push_subscription WHEN OLD.id = 'late'
    BEGIN SELECT RAISE(ABORT, 'no'); END;
  `);
  const log = t.mock.method(console, 'error', () => {});

  assert.equal((await change(context)).status, 200);
  assert.ok(log.mock.calls.some(({ arguments: [message] }) => /second disconnect/.test(String(message))));
});
