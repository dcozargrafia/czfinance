import type { AppEnv } from '../app-env.ts';
import { openTestDb } from './fake-d1.ts';
// Here too, for a test file run on its own.
import './no-network.ts';
import './ts-imports.ts';

const { default: app } = await import('../index.ts');
const { createDb } = await import('../db.ts');

const TEST_SECRET = 'test-secret-that-is-long-enough-for-http-wiring';

/** Minimal R2 stub for HTTP tests that do not exercise binary storage. */
function noopBucket(): R2Bucket {
  return {
    put: async () => null,
    get: async () => null,
    delete: async () => {},
  } as unknown as R2Bucket;
}

/**
 * Lightweight HTTP harness around the real Hono `app` in `index.ts`, backed by in-memory SQLite
 * via `fake-d1.ts`.
 */
export function createTestApp(envOverrides: Partial<AppEnv['Bindings']> = {}) {
  const { sqlite, d1 } = openTestDb();
  const db = createDb(d1);
  const env = {
    DB: d1,
    DOCUMENTS: noopBucket(),
    BETTER_AUTH_SECRET: TEST_SECRET,
    ...envOverrides,
  } as AppEnv['Bindings'];

  // The execution context is what a Worker keeps working after the browser leaves; tests that need
  // it pass their own, and every other request runs as one without it.
  const request = (path: string, init?: RequestInit, executionCtx?: ExecutionContext) =>
    app.request(new Request(`https://app.test${path}`, init), undefined, env, executionCtx);

  /** Signs up a real user through Better Auth and returns the session Cookie header + userId. */
  async function signUp(email = 'ana@example.com', password = 'password1234', name = 'Ana') {
    const res = await request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://app.test' },
      body: JSON.stringify({ email, password, confirmPassword: password, name }),
    });
    if (!res.ok) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
    const setCookies = res.headers.getSetCookie?.() ?? [];
    const cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
    const body = (await res.json()) as { user: { id: string } };
    return { userId: body.user.id, cookie };
  }

  return { sqlite, d1, db, env, request, signUp };
}
