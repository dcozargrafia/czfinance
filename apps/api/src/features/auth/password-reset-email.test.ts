import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createTestApp } from '../../test/app.ts';

const REGISTERED = 'ana@example.com';

type App = ReturnType<typeof createTestApp>;

/** An instance with one account and a Resend that answers what `respond` says. */
async function appWithEmail(t: TestContext, respond: () => Promise<Response>) {
  const app = createTestApp({ EMAIL_FROM: 'no-reply@app.test', RESEND_API_KEY: 'test-key' });
  await app.signUp(REGISTERED);
  const send = t.mock.method(globalThis, 'fetch', respond);
  return { app, send };
}

/** A Worker execution context whose `waitUntil` only records what the runtime keeps running. */
function recordingContext() {
  const tasks: Promise<unknown>[] = [];
  const executionCtx = {
    waitUntil: (task: Promise<unknown>) => void tasks.push(task),
    passThroughOnException: () => {},
  } as unknown as ExecutionContext;
  return { tasks, executionCtx };
}

function requestReset(app: App, email: string, executionCtx?: ExecutionContext) {
  return app.request(
    '/api/auth/request-password-reset',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://app.test' },
      body: JSON.stringify({ email }),
    },
    executionCtx,
  );
}

test('a provider that never answers does not hold the reset request', { timeout: 5_000 }, async (t) => {
  const { app, send } = await appWithEmail(t, () => new Promise<Response>(() => {}));
  const { tasks, executionCtx } = recordingContext();

  const known = await requestReset(app, REGISTERED, executionCtx);
  assert.equal(known.status, 200);
  assert.equal(send.mock.callCount(), 1, 'the send started');
  assert.equal(tasks.length, 1, 'the runtime was asked to keep the send alive');

  const unknown = await requestReset(app, 'nobody@example.com', executionCtx);
  assert.deepEqual(await known.json(), await unknown.json());
  assert.equal(tasks.length, 1, 'an unknown address sends nothing');
});

test('each request keeps its own send alive', async (t) => {
  const { app } = await appWithEmail(t, async () => new Response('{}'));
  const first = recordingContext();
  const second = recordingContext();

  await requestReset(app, REGISTERED, first.executionCtx);
  await requestReset(app, REGISTERED, second.executionCtx);

  assert.equal(first.tasks.length, 1);
  assert.equal(second.tasks.length, 1);
});

test('a send that fails in the background is logged and the answer stays the same', { timeout: 5_000 }, async (t) => {
  let fail = (_error: Error) => {};
  const { app } = await appWithEmail(t, () => new Promise<Response>((_, reject) => (fail = reject)));
  const logged = t.mock.method(console, 'error', () => {});
  const { tasks, executionCtx } = recordingContext();
  const failures = () =>
    logged.mock.calls.filter((call) => String(call.arguments[0]).includes('auth.reset_email_failed'));

  const response = await requestReset(app, REGISTERED, executionCtx);
  assert.equal(response.status, 200);
  assert.equal(failures().length, 0);

  fail(new Error('provider down'));
  await Promise.all(tasks);
  assert.equal(failures().length, 1);
});

test('without an execution context the send finishes before the answer', async (t) => {
  let delivered = false;
  const { app } = await appWithEmail(t, async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    delivered = true;
    return new Response('{}');
  });

  const response = await requestReset(app, REGISTERED);
  assert.equal(response.status, 200);
  assert.equal(delivered, true);
});

test('the email comes in the language of the request', async (t) => {
  const { app, send } = await appWithEmail(t, async () => new Response('{}'));
  const subjectIn = async (language: string) => {
    await app.request('/api/auth/request-password-reset', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://app.test', 'accept-language': language },
      body: JSON.stringify({ email: REGISTERED }),
    });
    const [, init] = send.mock.calls.at(-1)!.arguments as unknown as [string, RequestInit];
    return (JSON.parse(String(init.body)) as { subject: string }).subject;
  };
  assert.equal(await subjectIn('es'), 'Restablece tu contraseña');
  assert.equal(await subjectIn('en'), 'Reset your password');
});
