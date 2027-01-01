import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { logged } from '../../test/logged.ts';

const PASSWORD = 'password1234';
const WRONG = 'not-the-password';
const EMAIL = 'ana@example.com';
const RAY = 'ray-1';

type Line = { event: string; timestamp: string; level: string };

/** The instance with its super_admin and Ana, and a way to see what a request writes about access. */
async function setup() {
  const app = createTestApp();
  const admin = await app.signUp('admin@example.com');
  const ana = await app.signUp(EMAIL);

  const send = (path: string, body: object, cookie = '') =>
    app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://app.test', 'cf-ray': RAY, cookie },
      body: JSON.stringify(body),
    });

  /** The `auth.*` events of a run, checking that no line of it carries a credential. */
  async function eventsOf(run: () => Response | Promise<Response>) {
    const { result, lines } = await logged(run);
    const written = lines.join('\n');
    const tokens = app.sqlite.prepare('SELECT token FROM session').all() as { token: string }[];
    for (const secret of [PASSWORD, WRONG, '@example.com', ...tokens.map(({ token }) => token)]) {
      assert.equal(written.includes(secret), false, `the log carries ${secret}`);
    }
    const events = lines
      .map((line) => JSON.parse(line) as Line)
      .filter(({ event }) => event.startsWith('auth.') && event !== 'auth.library')
      .map(({ timestamp: _timestamp, level: _level, ...rest }) => rest);
    return { status: result.status, events };
  }

  return { app, admin, ana, send, eventsOf };
}

const signIn = '/api/auth/sign-in/email';

test('a failed sign-in names the account by id, and says null when the email has none', async () => {
  const { ana, send, eventsOf } = await setup();
  const failed = { event: 'auth.sign_in_failed', requestId: RAY, reason: 'INVALID_EMAIL_OR_PASSWORD' };

  const known = await eventsOf(() => send(signIn, { email: EMAIL, password: WRONG }));
  assert.deepEqual(known, { status: 401, events: [{ ...failed, userId: ana.userId }] });

  const unknown = await eventsOf(() => send(signIn, { email: 'nobody@example.com', password: WRONG }));
  assert.deepEqual(unknown, { status: 401, events: [{ ...failed, userId: null }] });
});

test('a sign-in that works, or a malformed one, writes no event', async () => {
  const { send, eventsOf } = await setup();
  assert.deepEqual(await eventsOf(() => send(signIn, { email: EMAIL, password: PASSWORD })), {
    status: 200,
    events: [],
  });
  assert.deepEqual((await eventsOf(() => send(signIn, { email: 'ana', password: WRONG }))).events, []);
});

test('an account that cannot be read leaves the answer of a failed sign-in as it was', async (t) => {
  const { app, send, eventsOf } = await setup();
  const prepare = app.d1.prepare.bind(app.d1);
  let userReads = 0;
  t.mock.method(app.d1, 'prepare', (query: string) => {
    if (/from "user"/.test(query) && ++userReads > 1) throw new Error('the database is gone');
    return prepare(query);
  });
  const { status, events } = await eventsOf(() => send(signIn, { email: EMAIL, password: WRONG }));
  assert.equal(status, 401);
  assert.deepEqual(events.map(({ event }) => event).sort(), ['auth.event_user_unread', 'auth.sign_in_failed']);
});

test('a wrong password is an event wherever a signed-in user is asked for it', async () => {
  const { ana, send, eventsOf } = await setup();
  const identity = { password: WRONG, confirmation: EMAIL };
  const change = { currentPassword: WRONG, newPassword: 'password4567', confirmPassword: 'password4567' };
  const cases = [
    { path: '/api/auth/change-password', body: change, status: 400, action: 'change_password' },
    { path: '/api/user-data/delete', body: identity, status: 403, action: 'delete_account' },
    { path: '/api/user-data/start-over', body: identity, status: 403, action: 'start_over' },
  ];
  for (const { path, body, status, action } of cases) {
    assert.deepEqual(await eventsOf(() => send(path, body, ana.cookie)), {
      status,
      events: [{ event: 'auth.password_check_failed', requestId: RAY, userId: ana.userId, action }],
    });
  }
});

test('each request over a limit is one event, with the user when the limit is theirs', async () => {
  const { ana, send, eventsOf } = await setup();
  const attempt = () => send(signIn, { email: 'nobody@example.com', password: WRONG });
  await logged(async () => {
    for (let tries = 0; tries < 10; tries++) await attempt();
  });
  assert.deepEqual(await eventsOf(attempt), {
    status: 429,
    events: [{ event: 'auth.limit_reached', requestId: RAY, path: signIn }],
  });

  const path = '/api/user-data/delete';
  const remove = () => send(path, { password: WRONG, confirmation: EMAIL }, ana.cookie);
  await logged(async () => {
    for (let tries = 0; tries < 5; tries++) await remove();
  });
  assert.deepEqual(await eventsOf(remove), {
    status: 429,
    events: [{ event: 'auth.limit_reached', requestId: RAY, path, userId: ana.userId }],
  });
});

test('a role change and a ban say who did it and to whom', async () => {
  const { admin, ana, send, eventsOf } = await setup();
  const who = { requestId: RAY, actorId: admin.userId, targetId: ana.userId };
  const asAdmin = (route: string, body: object) =>
    eventsOf(() => send(`/api/auth/admin/${route}`, { userId: ana.userId, ...body }, admin.cookie));

  assert.deepEqual((await asAdmin('set-role', { role: 'super_admin' })).events, [
    { event: 'auth.role_changed', ...who, role: 'super_admin' },
  ]);
  assert.deepEqual((await asAdmin('ban-user', { banReason: 'wrote to me', banExpiresIn: 3600 })).events, [
    { event: 'auth.user_banned', ...who, expiresInSeconds: 3600 },
  ]);
  assert.deepEqual((await eventsOf(() => send(signIn, { email: EMAIL, password: PASSWORD }))).events, [
    { event: 'auth.sign_in_failed', requestId: RAY, reason: 'BANNED_USER', userId: ana.userId },
  ]);
  assert.deepEqual((await asAdmin('unban-user', {})).events, [{ event: 'auth.user_unbanned', ...who }]);
});

test('a refused change of role writes no event', async () => {
  const { admin, ana, send, eventsOf } = await setup();
  const { status, events } = await eventsOf(() =>
    send('/api/auth/admin/set-role', { userId: admin.userId, role: 'user' }, ana.cookie),
  );
  assert.ok(status >= 400);
  assert.deepEqual(events, []);
});

test('the first account of an instance is a role change that nobody made', async () => {
  const app = createTestApp();
  const { result, lines } = await logged(() => app.signUp(EMAIL));
  const events = lines.map((line) => JSON.parse(line)).filter(({ event }) => event === 'auth.role_changed');
  assert.deepEqual(
    events.map(({ actorId, targetId, role }) => ({ actorId, targetId, role })),
    [{ actorId: null, targetId: result.userId, role: 'super_admin' }],
  );
});
