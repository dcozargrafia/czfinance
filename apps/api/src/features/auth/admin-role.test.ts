import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin } from 'better-auth/plugins';
import { createTestApp } from '../../test/app.ts';

/**
 * Every route of Better Auth's admin plugin, with a request it would accept and what a super_admin gets.
 * The console at `/admin` uses the ones that answer 200.
 */
const routes = (userId: string, sessionToken: string): Record<string, { body?: object; status: number }> => ({
  '/admin/list-users': { status: 200 },
  '/admin/set-role': { body: { userId, role: 'user' }, status: 200 },
  '/admin/ban-user': { body: { userId }, status: 200 },
  '/admin/unban-user': { body: { userId }, status: 200 },
  '/admin/get-user': { status: 403 },
  '/admin/create-user': { body: { email: 'new@example.com', name: 'New', password: 'password1234' }, status: 403 },
  '/admin/update-user': { body: { userId, data: { name: 'Eva', email: 'eva@example.com' } }, status: 403 },
  '/admin/remove-user': { body: { userId }, status: 403 },
  '/admin/set-user-password': { body: { userId, newPassword: 'password4567' }, status: 403 },
  '/admin/impersonate-user': { body: { userId }, status: 403 },
  '/admin/list-user-sessions': { body: { userId }, status: 403 },
  '/admin/revoke-user-session': { body: { sessionToken }, status: 403 },
  '/admin/revoke-user-sessions': { body: { userId }, status: 403 },
  // These two ask for no permission: one tells the caller its own, the other needs a session that acts for somebody.
  '/admin/has-permission': { body: { permissions: { user: ['ban'] } }, status: 200 },
  '/admin/stop-impersonating': { body: {}, status: 400 },
});

test('a super_admin lists users, changes their role and bans them, and every other admin route is refused', async () => {
  const app = createTestApp();
  const superAdmin = await app.signUp('admin@example.com');
  const { userId } = await app.signUp('ana@example.com');
  const { token } = app.sqlite.prepare('SELECT token FROM session WHERE user_id = ?').get(userId) as { token: string };
  const expected = routes(userId, token);
  const paths = Object.values(admin().endpoints).map((endpoint) => endpoint.path);
  assert.deepEqual([...paths].sort(), Object.keys(expected).sort(), 'the plugin has a route this test does not list');

  const accountOf = () => app.sqlite.prepare('SELECT password FROM account WHERE user_id = ?').get(userId);
  const account = accountOf();
  const answers: Record<string, number> = {};
  for (const [path, { body }] of Object.entries(expected)) {
    const headers = { cookie: superAdmin.cookie, origin: 'https://app.test', 'content-type': 'application/json' };
    const response = body
      ? await app.request(`/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
      : await app.request(`/api/auth${path}?id=${userId}`, { headers });
    answers[path] = response.status;
  }

  assert.deepEqual(answers, Object.fromEntries(Object.entries(expected).map(([path, { status }]) => [path, status])));
  assert.deepEqual(accountOf(), account);
  const people = app.sqlite.prepare('SELECT name, email FROM user ORDER BY email').all();
  assert.deepEqual(
    people.map(({ email }) => email),
    ['admin@example.com', 'ana@example.com'],
  );
});

test('a user who is not a super_admin is refused by the routes the console uses', async () => {
  const app = createTestApp();
  await app.signUp('admin@example.com');
  const { cookie } = await app.signUp('ana@example.com');
  const { userId } = await app.signUp('luis@example.com');
  const headers = { cookie, origin: 'https://app.test', 'content-type': 'application/json' };

  assert.equal((await app.request('/api/auth/admin/list-users', { headers })).status, 403);
  for (const [action, body] of [
    ['set-role', { userId, role: 'super_admin' }],
    ['ban-user', { userId }],
    ['unban-user', { userId }],
  ] as const) {
    const init = { method: 'POST', headers, body: JSON.stringify(body) };
    assert.equal((await app.request(`/api/auth/admin/${action}`, init)).status, 403);
  }
});
