import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { logged } from '../../test/logged.ts';

const { hashPassword } = await import('better-auth/crypto');
const { createInvite } = await import('../admin/invites.ts');

const EMAIL = 'ana@example.com';
const PASSWORD = 'password1234';
const LEAKED = 'a-leaked-password';
const GOOD = 'a-password-nobody-has';
const RANGE = 'https://api.pwnedpasswords.com/range/';

const sha1 = (text: string) => createHash('sha1').update(text).digest('hex').toUpperCase();

/** Have I Been Pwned with one leaked password, and a sender whose last email can be read. */
function fakeServices(t: TestContext, answer?: (signal: AbortSignal) => Promise<Response>) {
  const asked: { url: string; headers: Headers }[] = [];
  const mail = { last: '' };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    if (!url.startsWith(RANGE)) {
      mail.last = String(init.body);
      return new Response('{}');
    }
    asked.push({ url, headers: new Headers(init.headers) });
    if (answer) return answer(init.signal!);
    // The good password comes as a padding line, which is seen 0 times.
    const lines = [`${'0'.repeat(35)}:7`, `${sha1(LEAKED).slice(5)}:42`, `${sha1(GOOD).slice(5)}:0`];
    return new Response(lines.join('\r\n'));
  });
  return { asked, mail };
}

async function setup() {
  const app = createTestApp({ EMAIL_FROM: 'no-reply@app.test', RESEND_API_KEY: 'test-key' });
  const ana = await app.signUp(EMAIL, PASSWORD);
  const post = (path: string, body: object, headers: Record<string, string> = {}) =>
    app.request(`/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://app.test', ...headers },
      body: JSON.stringify(body),
    });
  const signUp = (password: string, more: object = {}, headers = {}) =>
    post(
      '/sign-up/email',
      { name: 'Bob', email: 'bob@example.com', password, confirmPassword: password, ...more },
      headers,
    );
  const change = (newPassword: string, currentPassword = PASSWORD) =>
    post('/change-password', { currentPassword, newPassword, confirmPassword: newPassword }, { cookie: ana.cookie });
  const reset = (token: string, newPassword: string) =>
    post('/reset-password', { token, newPassword, confirmPassword: newPassword });
  const signIn = (password: string) => post('/sign-in/email', { email: EMAIL, password });
  const askForLink = async (mail: { last: string }) => {
    await post('/request-password-reset', { email: EMAIL });
    const token = /reset-password\/([\w-]+)/.exec(mail.last)?.[1];
    assert.ok(token);
    return token;
  };
  return { app, ana, signUp, change, reset, signIn, askForLink };
}

const refusal = async (response: Response) => [response.status, ((await response.json()) as { code?: string }).code];

test('a leaked password is refused on sign-up, change and reset, and a good one passes', async (t) => {
  const { mail } = fakeServices(t);
  const { signUp, change, reset, signIn, askForLink } = await setup();
  const refused = [400, 'PASSWORD_COMPROMISED'];
  const token = await askForLink(mail);

  assert.deepEqual(await refusal(await signUp(LEAKED)), refused);
  assert.deepEqual(await refusal(await change(LEAKED)), refused);
  assert.deepEqual(await refusal(await reset(token, LEAKED)), refused);
  assert.equal((await signIn(PASSWORD)).status, 200);

  assert.equal((await signUp(GOOD)).status, 200);
  // The refusal left the link as it was.
  assert.equal((await reset(token, GOOD)).status, 200);
  assert.equal((await signIn(GOOD)).status, 200);
});

test('the refusal reads in the language of the request', async (t) => {
  fakeServices(t);
  const { signUp } = await setup();
  const message = async (language: string) =>
    ((await (await signUp(LEAKED, {}, { 'accept-language': language })).json()) as { message: string }).message;
  assert.equal(await message('en'), 'This password appears in known data leaks. Choose a different one.');
  assert.equal(await message('es'), 'Esta contraseña aparece en filtraciones conocidas. Elige otra.');
});

test('a refused password spends no use of the invite', async (t) => {
  fakeServices(t);
  const { app, ana, signUp } = await setup();
  app.sqlite.exec(
    `INSERT INTO instance_settings (id, registration_mode, demo_enabled, updated_at) VALUES ('default', 'invite_only', 1, 1)`,
  );
  const { token } = await createInvite(app.db, ana.userId, 'https://app.test', { maxUses: 1 });
  app.sqlite.exec('CREATE TABLE spent (uses INTEGER)');
  app.sqlite.exec('CREATE TRIGGER spend AFTER UPDATE ON invite BEGIN INSERT INTO spent VALUES (NEW.uses_count); END');
  const invited = (password: string) => signUp(password, { inviteCode: token });
  const spent = () => app.sqlite.prepare('SELECT uses FROM spent').all().length;

  assert.deepEqual(await refusal(await invited(LEAKED)), [400, 'PASSWORD_COMPROMISED']);
  assert.deepEqual(await refusal(await invited('elevenchars')), [400, 'PASSWORD_TOO_SHORT']);
  assert.equal(spent(), 0);
  assert.equal((await invited(GOOD)).status, 200);
  assert.equal(spent(), 1);
});

test('only the first five characters of the hash are sent, once, and never for a password that cannot be saved', async (t) => {
  const { asked } = fakeServices(t);
  const { signUp, reset, signIn } = await setup();
  asked.length = 0;
  await signUp(GOOD);
  assert.deepEqual(
    asked.map(({ url, headers }) => [url, headers.get('add-padding')]),
    [[`${RANGE}${sha1(GOOD).slice(0, 5)}`, 'true']],
  );

  asked.length = 0;
  await signUp('elevenchars');
  await reset('no-such-link', GOOD);
  await signIn(PASSWORD);
  assert.deepEqual(asked, []);
});

const noAnswer = (signal: AbortSignal) =>
  new Promise<never>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

const FAILURES: Record<string, { answer: (signal: AbortSignal) => Promise<Response>; reason: string }> = {
  'is down': { answer: async () => new Response('no', { status: 503 }), reason: 'http_503' },
  'cannot be reached': {
    answer: async () => {
      throw new TypeError(`fetch failed: ${RANGE}${sha1(LEAKED).slice(0, 5)}`);
    },
    reason: 'TypeError',
  },
  'does not answer in time': { answer: noAnswer, reason: 'TimeoutError' },
  'stops half way': {
    answer: async (signal) =>
      new Response(new ReadableStream({ start: (stream) => void noAnswer(signal).catch((e) => stream.error(e)) })),
    reason: 'TimeoutError',
  },
};

for (const [name, { answer, reason }] of Object.entries(FAILURES)) {
  test(`a password is accepted when the leak service ${name}, and the log says why without it`, async (t) => {
    // The same signal, sooner: nobody waits two seconds here.
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const asked = t.mock.method(AbortSignal, 'timeout', () => timeout(20));
    const { signUp } = await setup();
    asked.mock.resetCalls();
    fakeServices(t, answer);
    const alive = setInterval(() => {}, 10);
    const { result, lines } = await logged(() => signUp(LEAKED, {}, { 'cf-ray': 'ray-1' }));
    clearInterval(alive);

    assert.equal(result.status, 200);
    assert.deepEqual(asked.mock.calls[0]?.arguments, [2_000]);
    const { timestamp: _at, ...line } = JSON.parse(lines.find((text) => text.includes('leak_check'))!);
    assert.deepEqual(line, { level: 'error', event: 'auth.leak_check_failed', requestId: 'ray-1', reason });
    for (const secret of [LEAKED, sha1(LEAKED), sha1(LEAKED).slice(0, 5)]) {
      assert.equal(lines.join('\n').includes(secret), false);
    }
  });
}

test('a new password needs twelve characters, and a shorter one in use keeps working', async (t) => {
  const { mail } = fakeServices(t);
  const { app, ana, signUp, change, reset, signIn, askForLink } = await setup();
  const token = await askForLink(mail);
  const short = 'eight888';
  app.sqlite.prepare('UPDATE account SET password = ? WHERE user_id = ?').run(await hashPassword(short), ana.userId);

  assert.equal((await signIn(short)).status, 200);
  assert.deepEqual(await refusal(await signUp('elevenchars')), [400, 'PASSWORD_TOO_SHORT']);
  assert.deepEqual(await refusal(await change('elevenchars', short)), [400, 'PASSWORD_TOO_SHORT']);
  assert.deepEqual(await refusal(await reset(token, 'elevenchars')), [400, 'PASSWORD_TOO_SHORT']);
  assert.equal((await change('twelve-chars', short)).status, 200);
});
