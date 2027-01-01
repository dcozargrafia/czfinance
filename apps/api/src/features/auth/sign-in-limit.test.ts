import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { logged } from '../../test/logged.ts';

const EMAIL = 'ana@example.com';
const NOBODY = 'nobody@example.com';
const PASSWORD = 'password1234';
const NEW_PASSWORD = 'another-password4567';
const WRONG = 'not-the-password';
const MAX = 20;
const HOUR_MS = 60 * 60 * 1000;
const SIGN_IN = '/api/auth/sign-in/email';
const WITH_EMAIL = { EMAIL_FROM: 'no-reply@app.test', RESEND_API_KEY: 'test-key' };

type Refusal = { code?: string; message?: string };

/** Ana's account, and sign-ins each from an address of its own, so only the account's limit applies. */
async function setup(env: Parameters<typeof createTestApp>[0] = {}) {
  const app = createTestApp(env);
  const ana = await app.signUp(EMAIL, PASSWORD);
  let sent = 0;
  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    app.request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://app.test',
        'cf-connecting-ip': `10.0.${sent >> 8}.${sent++ & 255}`,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  const signIn = (email: string, password: string, headers?: Record<string, string>) =>
    post(SIGN_IN, { email, password }, headers);
  const fail = (times: number, email = EMAIL) =>
    logged(async () => {
      const statuses: number[] = [];
      for (let i = 0; i < times; i++) statuses.push((await signIn(email, WRONG)).status);
      return statuses;
    }).then(({ result }) => result);
  const counters = () =>
    app.sqlite.prepare("SELECT key, count FROM rate_limit WHERE key LIKE 'sign-in-account:%'").all() as {
      key: string;
      count: number;
    }[];
  return { app, ana, post, signIn, fail, counters };
}

/** Sets a new password from the emailed link, as the owner would. */
async function resetPassword({ post }: Awaited<ReturnType<typeof setup>>, t: import('node:test').TestContext) {
  let email = '';
  const offline = globalThis.fetch;
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (!url.includes('resend')) return offline(url, init);
    email = String(init.body);
    return new Response('{}');
  });
  assert.equal((await post('/api/auth/request-password-reset', { email: EMAIL })).status, 200);
  fetchMock.mock.restore();
  const token = /reset-password\/([\w-]+)/.exec(email)?.[1];
  return post('/api/auth/reset-password', { token, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
}

test('the 21st attempt on an account is refused from any address, the right password included', async () => {
  const { ana, app, fail, signIn } = await setup();
  assert.deepEqual(await fail(MAX), Array(MAX).fill(401));
  assert.deepEqual(await fail(1), [429]);
  assert.equal((await signIn(EMAIL, PASSWORD)).status, 429);

  // A session already open is not a sign-in.
  assert.equal((await app.request('/api/categories', { headers: { cookie: ana.cookie } })).status, 200);
  assert.deepEqual(await fail(1, NOBODY), [401]);
});

test('the answer is the same with and without an account, before and over the limit', async () => {
  const { fail, signIn } = await setup();
  const answer = async (email: string) => {
    const { result } = await logged(() => signIn(email, WRONG));
    return { status: result.status, body: await result.json(), headers: [...result.headers.keys()] };
  };
  assert.deepEqual(await answer(EMAIL), await answer(NOBODY));
  await fail(MAX - 1);
  await fail(MAX - 1, NOBODY);
  const refused = await answer(EMAIL);
  assert.equal(refused.status, 429);
  assert.deepEqual(refused, await answer(NOBODY));
});

test('a banned account is told so only with the right password', async () => {
  const { ana, app, signIn } = await setup();
  app.sqlite.prepare('UPDATE user SET banned = 1 WHERE id = ?').run(ana.userId);
  const answer = async (email: string, password: string) => {
    const { result } = await logged(() => signIn(email, password));
    return { status: result.status, body: await result.json(), headers: [...result.headers.keys()] };
  };
  assert.deepEqual(await answer(EMAIL, WRONG), await answer(NOBODY, WRONG));
  const right = await answer(EMAIL, PASSWORD);
  assert.deepEqual([right.status, (right.body as Refusal).code], [403, 'BANNED_USER']);
});

test('the refusal says how to get in, in the language of the request', async () => {
  const messages = async (env: Parameters<typeof createTestApp>[0]) => {
    const { fail, signIn } = await setup(env);
    await fail(MAX);
    const inLanguage = async (language: string) =>
      (await (await signIn(EMAIL, PASSWORD, { 'accept-language': language })).json()) as Refusal;
    return [await inLanguage('en'), await inLanguage('es')];
  };
  const code = 'TOO_MANY_FAILED_SIGN_INS';
  assert.deepEqual(await messages(WITH_EMAIL), [
    { code, message: 'Too many failed attempts with this email. Wait an hour, or reset your password.' },
    { code, message: 'Demasiados intentos fallidos con este correo. Espera una hora o restablece tu contraseña.' },
  ]);
  // With no way to send the link, it is not offered.
  assert.deepEqual(await messages({}), [
    { code, message: 'Too many failed attempts with this email. Wait an hour and try again.' },
    { code, message: 'Demasiados intentos fallidos con este correo. Espera una hora e inténtalo de nuevo.' },
  ]);
});

test('signing in clears the attempts', async () => {
  const { fail, signIn, counters } = await setup();
  await fail(MAX - 1);
  assert.equal((await signIn(EMAIL, PASSWORD)).status, 200);
  assert.deepEqual(counters(), []);
  assert.deepEqual(await fail(MAX), Array(MAX).fill(401));
});

test('a password reset clears the attempts, once the new password is saved', async (t) => {
  const context = await setup(WITH_EMAIL);
  const { fail, signIn, post } = context;
  await fail(MAX);
  const dead = { token: 'no-such-link', newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD };
  assert.equal((await logged(() => post('/api/auth/reset-password', dead))).result.status, 400);
  assert.equal((await signIn(EMAIL, PASSWORD)).status, 429);

  assert.equal((await resetPassword(context, t)).status, 200);
  assert.equal((await signIn(EMAIL, NEW_PASSWORD)).status, 200);
});

test('a sign-in stands when its attempts cannot be cleared', async () => {
  const { app, signIn } = await setup();
  app.sqlite.exec("CREATE TRIGGER keep BEFORE DELETE ON rate_limit BEGIN SELECT RAISE(ABORT, 'refused'); END");
  const { result, lines } = await logged(() => signIn(EMAIL, PASSWORD));
  assert.equal(result.status, 200);
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).event),
    ['auth.sign_in_limit_not_cleared'],
  );
  assert.equal(lines.join().includes(EMAIL), false);
});

test('attempts that cannot be counted refuse the sign-in with the usual failure', async () => {
  const { app, signIn } = await setup();
  app.sqlite.exec(`CREATE TRIGGER fail BEFORE INSERT ON rate_limit WHEN NEW.key LIKE 'sign-in-account:%'
    BEGIN SELECT RAISE(ABORT, 'refused'); END`);
  const { result, lines } = await logged(() => signIn(EMAIL, PASSWORD));
  assert.equal(result.status, 500);
  assert.equal(((await result.json()) as Refusal).code, 'internal');
  assert.deepEqual(result.headers.getSetCookie(), []);
  assert.equal(lines.filter((line) => line.includes('http.unhandled_error')).length, 1);
});

test('attempts add up until an hour passes with none, and a refused one does not extend the wait', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-01T10:00:00Z') });
  const { fail } = await setup();
  await fail(MAX - 1);
  t.mock.timers.tick(HOUR_MS - 1_000);
  assert.deepEqual(await fail(2), [401, 429]);
  t.mock.timers.tick(HOUR_MS - 1_000);
  assert.deepEqual(await fail(1), [429]);
  t.mock.timers.tick(1_000);
  assert.deepEqual(await fail(1), [401]);
});

test('one counter per account, however the email is written, and the email is not in it', async () => {
  const { fail, counters } = await setup();
  await fail(1, EMAIL);
  await fail(1, 'ANA@Example.com');
  const [counter, ...others] = counters();
  assert.deepEqual(others, []);
  assert.equal(counter?.count, 2);
  assert.match(counter.key, /^sign-in-account:[0-9a-f]{64}$/);

  // With spaces Better Auth checks no password at all.
  assert.deepEqual(await fail(1, ` ${EMAIL} `), [400]);
  assert.deepEqual(await fail(1, `${'a'.repeat(100_000)}@example.com`), [401]);
  assert.ok(counters().every(({ key }) => key.length === counter.key.length));
});

test('a request Better Auth refuses for its origin does not count', async () => {
  const { app, ana, signIn, counters } = await setup();
  const other = { origin: 'https://other.test' };
  const crossSite = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' };
  for (const headers of [other, crossSite, { ...other, cookie: ana.cookie }]) {
    const { result } = await logged(() => signIn(EMAIL, WRONG, headers));
    assert.equal(result.status, 403);
  }
  // The same from a plain form, which a browser sends with no question asked.
  const form = await logged(() =>
    app.request(SIGN_IN, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...other },
      body: new URLSearchParams({ email: EMAIL, password: WRONG }).toString(),
    }),
  );
  assert.equal(form.result.status, 403);
  assert.deepEqual(counters(), []);
});

test('a sign-in over the limit is one event, with the account when there is one', async () => {
  const { ana, fail, signIn } = await setup();
  for (const [email, userId] of [
    [EMAIL, ana.userId],
    [NOBODY, null],
  ] as const) {
    await fail(MAX, email);
    const { lines } = await logged(() => signIn(email, WRONG, { 'cf-ray': 'ray-1' }));
    const events = lines.map((line) => JSON.parse(line)).map(({ timestamp: _at, level: _level, ...rest }) => rest);
    assert.deepEqual(events, [{ event: 'auth.limit_reached', requestId: 'ray-1', path: SIGN_IN, userId }]);
  }
});
