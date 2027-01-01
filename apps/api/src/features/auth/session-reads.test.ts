import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';

type TestApp = ReturnType<typeof createTestApp>;

/** The routes the rules must hold on: a normal one, an administration one, and the web's own check. */
const REST_ROUTE = '/api/categories';
const ADMIN_ROUTE = '/api/admin/settings';
const GET_SESSION = '/api/auth/get-session';

/** The table each statement prepared from here on touches, in order. */
function recordTables(t: { mock: typeof test.mock }, { d1 }: TestApp) {
  const tables: string[] = [];
  const prepare = d1.prepare.bind(d1);
  t.mock.method(d1, 'prepare', (sql: string) => {
    tables.push(/(?:from|into|update) "(\w+)"/i.exec(sql)?.[1] ?? sql);
    return prepare(sql);
  });
  return tables;
}

const get = (app: TestApp, path: string, cookie?: string) =>
  app.request(path, { headers: cookie === undefined ? {} : { cookie } });

/** `set-cookie` as name → the rest of the line. */
const setCookies = (response: Response) =>
  new Map(response.headers.getSetCookie().map((line) => [line.slice(0, line.indexOf('=')), line]));

const SESSION_COOKIE = '__Secure-better-auth.session_token';

for (const path of [REST_ROUTE, ADMIN_ROUTE]) {
  test(`${path} reads the session and its user, then goes straight to its own query`, async (t) => {
    const app = createTestApp();
    const { cookie } = await app.signUp();
    const tables = recordTables(t, app);

    assert.equal((await get(app, path, cookie)).status, 200);
    assert.deepEqual(tables.slice(0, 2), ['session', 'user']);
    assert.ok(tables.length > 2, 'the route made its own query');
    assert.ok(!tables.includes('oauth_resource') && !tables.includes('jwks'), tables.join());
  });
}

test('get-session reads the session and its user, and nothing else', async (t) => {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  const tables = recordTables(t, app);

  const response = await get(app, GET_SESSION, cookie);
  const body = (await response.json()) as { user: { id: string; role: string; isAnonymous: boolean } };
  assert.equal(body.user.id, userId);
  assert.equal(body.user.role, 'super_admin');
  assert.equal(body.user.isAnonymous, false);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(tables, ['session', 'user']);
});

test('every other auth route is served by the full instance', async (t) => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  const tables = recordTables(t, app);

  for (const path of ['/api/auth/list-sessions', '/api/auth/jwks', '/.well-known/oauth-protected-resource/mcp']) {
    tables.length = 0;
    assert.equal((await get(app, path, cookie)).status, 200, path);
    assert.ok(tables.includes('oauth_resource'), path);
  }
});

/** Each way a session stops being valid: returns the cookie the browser would still send. */
const INVALID_SESSIONS: Record<string, (app: TestApp, cookie: string, userId: string) => Promise<string | undefined>> =
  {
    missing: async () => undefined,
    tampered: async (_app, cookie) => cookie.replace(/session_token=./, (match) => `${match}x`),
    expired: async ({ sqlite }, cookie) => {
      sqlite.exec('UPDATE session SET expires_at = 1000');
      return cookie;
    },
    'signed-out': async (app, cookie) => {
      const response = await app.request('/api/auth/sign-out', {
        method: 'POST',
        headers: { cookie, origin: 'https://app.test', 'content-type': 'application/json' },
        body: '{}',
      });
      assert.equal(response.status, 200);
      return cookie;
    },
    banned: async (app, cookie, userId) => {
      // Two super admins, because the last one cannot be banned.
      const other = await app.signUp('admin@example.com');
      app.sqlite.prepare(`UPDATE user SET role = 'super_admin' WHERE id = ?`).run(other.userId);
      const response = await app.request('/api/auth/admin/ban-user', {
        method: 'POST',
        headers: { cookie: other.cookie, origin: 'https://app.test', 'content-type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      assert.equal(response.status, 200, await response.text());
      return cookie;
    },
  };

for (const [name, invalidate] of Object.entries(INVALID_SESSIONS)) {
  test(`${name} session: refused on normal and admin routes, and get-session answers null`, async () => {
    const app = createTestApp();
    const { userId, cookie } = await app.signUp();
    assert.equal((await get(app, ADMIN_ROUTE, cookie)).status, 200);

    const stale = await invalidate(app, cookie, userId);
    assert.equal((await get(app, REST_ROUTE, stale)).status, 401);
    assert.equal((await get(app, ADMIN_ROUTE, stale)).status, 401);
    const response = await get(app, GET_SESSION, stale);
    assert.equal(response.status, 200);
    assert.equal(await response.json(), null);
  });
}

test('get-session expires the cookies of an expired session', async () => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  app.sqlite.exec('UPDATE session SET expires_at = 1000');
  const cookies = setCookies(await get(app, GET_SESSION, cookie));
  assert.match(cookies.get(SESSION_COOKIE) ?? '', /Max-Age=0/);
});

const DAY = 24 * 60 * 60 * 1000;

const expiryOf = ({ sqlite }: TestApp) =>
  (sqlite.prepare('SELECT expires_at FROM session').get() as { expires_at: number }).expires_at;

/** Thirty days of life, renewed at most once a day. */
const SESSION_DAYS = 30;

/** Leaves the session with these days of life. Returns its expiry. */
function setDaysLeft({ sqlite }: TestApp, days: number) {
  const expiresAt = Date.now() + days * DAY;
  sqlite.prepare('UPDATE session SET expires_at = ?').run(expiresAt);
  return expiresAt;
}

/** A session last renewed two days ago. */
const makeRenewalDue = (app: TestApp) => setDaysLeft(app, SESSION_DAYS - 2);

/** Fails unless the row and the cookie of this response both end thirty days from now. */
function assertFullLength(app: TestApp, response: Response) {
  const maxAge = Number(/Max-Age=(\d+)/.exec(setCookies(response).get(SESSION_COOKIE) ?? '')?.[1]);
  assert.equal(maxAge, (SESSION_DAYS * DAY) / 1000);
  assert.ok(Math.abs(expiryOf(app) - (Date.now() + maxAge * 1000)) < 60_000, 'the row ends with the cookie');
}

/** Fails unless this response moved the row and gave the browser a cookie that lasts as long. */
function assertRenewed(app: TestApp, response: Response, before: number) {
  assertFullLength(app, response);
  assert.ok(expiryOf(app) > before + DAY);
}

const signInRequest = (app: TestApp, path: string, body: object, cookie = '') =>
  app.request(`/api/auth/${path}`, {
    method: 'POST',
    headers: { cookie, origin: 'https://app.test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

test('signing in opens a session of thirty days, row and cookie', async () => {
  const app = createTestApp();
  await app.signUp();
  app.sqlite.exec('DELETE FROM session');
  const credentials = { email: 'ana@example.com', password: 'password1234' };
  assertFullLength(app, await signInRequest(app, 'sign-in/email', credentials));
});

test('a guest that signs up gets the thirty days of any account', async () => {
  const app = createTestApp();
  const guest = await signInRequest(app, 'sign-in/anonymous', {});
  const cookie = guest.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  const account = { email: 'ana@example.com', password: 'password1234', confirmPassword: 'password1234', name: 'Ana' };
  const response = await signInRequest(app, 'sign-up/email', account, cookie);
  assert.equal(response.status, 200);
  const users = app.sqlite.prepare('SELECT is_anonymous FROM user').all();
  assert.deepEqual(
    users.map((row) => ({ ...row })),
    [{ is_anonymous: 0 }],
  );
  assertFullLength(app, response);
});

test('get-session leaves a session renewed less than a day ago as it is', async () => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  const before = setDaysLeft(app, SESSION_DAYS - 0.9);
  assert.equal(setCookies(await get(app, GET_SESSION, cookie)).get(SESSION_COOKIE), undefined);
  assert.equal(expiryOf(app), before);
});

test('a session opened when they lasted seven days gets its thirty on its next use, however new', async () => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  const before = setDaysLeft(app, 7);
  assertRenewed(app, await get(app, GET_SESSION, cookie), before);
});

test('get-session renews a session that is due, row and cookie', async () => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  const before = makeRenewalDue(app);
  assertRenewed(app, await get(app, GET_SESSION, cookie), before);
});

for (const path of [REST_ROUTE, ADMIN_ROUTE]) {
  test(`${path} leaves a session that is due for get-session to renew`, async () => {
    const app = createTestApp();
    const { cookie } = await app.signUp();
    const before = makeRenewalDue(app);

    const response = await get(app, path, cookie);
    assert.equal(response.status, 200);
    assert.equal(expiryOf(app), before, 'the row keeps its date');
    assert.deepEqual(response.headers.getSetCookie(), []);

    assertRenewed(app, await get(app, GET_SESSION, cookie), before);
  });
}

test('data asked for at the same time as a session that is due does not take its renewal', async () => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  const before = makeRenewalDue(app);

  const [first, session, last] = await Promise.all(
    [REST_ROUTE, GET_SESSION, ADMIN_ROUTE].map((path) => get(app, path, cookie)),
  );
  assert.deepEqual([first?.status, last?.status], [200, 200]);
  assert.ok(session);
  assertRenewed(app, session, before);
});

test('get-session is never throttled, and still refuses a POST', async () => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  for (let i = 0; i < 100; i += 1) assert.equal((await get(app, GET_SESSION, cookie)).status, 200);

  const post = await app.request(GET_SESSION, { method: 'POST', headers: { cookie, origin: 'https://app.test' } });
  assert.equal(post.status, 405);
});
