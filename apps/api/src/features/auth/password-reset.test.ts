import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';

const EMAIL = 'ana@example.com';
const OLD_PASSWORD = 'password1234';
const NEW_PASSWORD = 'another-password4567';

test('a password reset signs out every session of the user, and only the new password works', async (t) => {
  const app = createTestApp({ EMAIL_FROM: 'no-reply@app.test', RESEND_API_KEY: 'test-key' });
  const post = (path: string, body: object) =>
    app.request(`/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://app.test' },
      body: JSON.stringify(body),
    });
  const signIn = (password: string) => post('/sign-in/email', { email: EMAIL, password });
  const cookieOf = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');
  // A REST route reads the session through the session instance; list-sessions, through the full one.
  const statuses = async (cookie: string) => {
    const paths = ['/api/categories', '/api/auth/list-sessions'];
    const responses = await Promise.all(paths.map((path) => app.request(path, { headers: { cookie } })));
    return responses.map((response) => response.status);
  };

  const { cookie: first } = await app.signUp(EMAIL, OLD_PASSWORD);
  const second = cookieOf(await signIn(OLD_PASSWORD));
  const { cookie: someoneElse } = await app.signUp('luis@example.com');
  for (const cookie of [first, second]) assert.deepEqual(await statuses(cookie), [200, 200]);

  let email = '';
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
    email = String(init.body);
    return new Response('{}');
  });
  assert.equal((await post('/request-password-reset', { email: EMAIL })).status, 200);
  const token = /reset-password\/([\w-]+)/.exec(email)?.[1];
  assert.ok(token, email);
  const reset = await post('/reset-password', { token, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
  assert.equal(reset.status, 200, await reset.text());

  for (const cookie of [first, second]) assert.deepEqual(await statuses(cookie), [401, 401]);
  assert.deepEqual(await statuses(someoneElse), [200, 200]);

  assert.equal((await signIn(OLD_PASSWORD)).status, 401);
  const signedIn = await signIn(NEW_PASSWORD);
  assert.equal(signedIn.status, 200);
  assert.deepEqual(await statuses(cookieOf(signedIn)), [200, 200]);
});
