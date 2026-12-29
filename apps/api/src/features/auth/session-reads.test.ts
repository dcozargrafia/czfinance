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

test('get-session renews a session that is due, row and cookie', async () => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  const day = 24 * 60 * 60 * 1000;
  // Seven days of life, renewed once a day: with five left, this one is due.
  const before = Date.now() + 5 * day;
  app.sqlite.prepare('UPDATE session SET expires_at = ?').run(before);

  const cookies = setCookies(await get(app, GET_SESSION, cookie));
  assert.match(cookies.get(SESSION_COOKIE) ?? '', new RegExp(`Max-Age=${(7 * day) / 1000}`));
  const { expires_at: after } = app.sqlite.prepare('SELECT expires_at FROM session').get() as { expires_at: number };
  assert.ok(after > before + day);
});

test('get-session is never throttled, and still refuses a POST', async () => {
  const app = createTestApp();
  const { cookie } = await app.signUp();
  for (let i = 0; i < 100; i += 1) assert.equal((await get(app, GET_SESSION, cookie)).status, 200);

  const post = await app.request(GET_SESSION, { method: 'POST', headers: { cookie, origin: 'https://app.test' } });
  assert.equal(post.status, 405);
});
