import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryAdapter, type MemoryDB } from 'better-auth/adapters/memory';
import { createAuth } from './auth.ts';

const origin = 'https://app.test';
const secret = 'test-secret-that-is-long-enough-for-the-tests';

/** The tables the memory adapter serves; the limiter keeps its counter in `rateLimit`. */
function emptyDb(): MemoryDB {
  return {
    user: [],
    session: [],
    account: [],
    verification: [],
    oauthApplication: [],
    oauthAccessToken: [],
    oauthConsent: [],
    oauthResource: [],
    rateLimit: [],
  };
}

/** The auth instance as a Worker builds it, reachable over its own HTTP router. */
function testAuth() {
  return createAuth(
    { BETTER_AUTH_SECRET: secret } as unknown as Parameters<typeof createAuth>[0],
    origin,
    memoryAdapter(emptyDb()),
  );
}

/** One request through the router, from the client IP Cloudflare reports. */
function call(auth: ReturnType<typeof testAuth>, path: string, ip: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set('cf-connecting-ip', ip);
  return auth.handler(new Request(`${origin}/api/auth${path}`, { ...init, headers }));
}

/** The session read the shell repeats on every navigation and hover; keep the count well past 60. */
const SESSION_READS = 100;

test('reading the session is never throttled, however often the shell asks', async () => {
  const auth = testAuth();
  const refused: number[] = [];
  for (let i = 0; i < SESSION_READS; i += 1) {
    const response = await call(auth, '/get-session', '203.0.113.9');
    if (response.status !== 200) refused.push(response.status);
  }
  assert.deepEqual(refused, []);
});

test('sign-in stays throttled: ten attempts in five minutes, and the eleventh is refused', async () => {
  const auth = testAuth();
  const attempt = () =>
    call(auth, '/sign-in/email', '198.51.100.7', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'ana@app.test', password: 'longenough12' }),
    });

  for (let i = 0; i < 10; i += 1) assert.equal((await attempt()).status, 401);
  assert.equal((await attempt()).status, 429);
});
