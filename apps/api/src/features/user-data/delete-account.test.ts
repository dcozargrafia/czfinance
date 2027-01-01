import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { BANK_KEY, json, stubProvider } from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';
import {
  deleteRequest,
  demote,
  ownedCounts,
  recordingBucket,
  sealBankCredential,
  seedUserEverywhere,
} from './user-data.fixture.ts';

type App = ReturnType<typeof createTestApp>;

const sessionCookieName = (cookie: string) =>
  cookie
    .split('; ')
    .map((pair) => pair.split('=')[0]!)
    .find((name) => name.includes('session_token'))!;

const rateLimitKey = (userId: string) => `delete-account:${userId}`;

const rateLimitRow = (sqlite: DatabaseSync, userId: string) =>
  sqlite
    .prepare('SELECT count, last_request AS lastRequest FROM rate_limit WHERE key = ?')
    .get(rateLimitKey(userId)) as { count: number; lastRequest: number } | undefined;

async function guestSession(app: App) {
  const res = await app.request('/api/auth/sign-in/anonymous', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://app.test' },
    body: '{}',
  });
  assert.equal(res.status, 200, `guest sign-in failed: ${await res.clone().text()}`);
  const cookie = (res.headers.getSetCookie?.() ?? []).map((value) => value.split(';')[0]).join('; ');
  const body = (await res.json()) as { user: { id: string } };
  return { userId: body.user.id, cookie };
}

test('POST /api/user-data/delete removes every row the caller owns and nobody else’s (S5)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = createTestApp();
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  demote(app.sqlite, a.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await seedUserEverywhere(app.sqlite, app.db, b.userId, 'b');
  app.sqlite
    .prepare(
      `INSERT INTO verification (id, identifier, value, expires_at) VALUES ('verification-other', 'reset-password:other', 'not-a-user', 9999999999999)`,
    )
    .run();
  const beforeB = ownedCounts(app.sqlite, b.userId);

  const res = await app.request(
    '/api/user-data/delete',
    deleteRequest(a.cookie, {
      password: 'password1234',
      confirmation: '  ANA@Example.COM ',
    }),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { deleted: true });

  assert.deepEqual(ownedCounts(app.sqlite, a.userId), Object.fromEntries(Object.keys(beforeB).map((key) => [key, 0])));
  assert.deepEqual(ownedCounts(app.sqlite, b.userId), beforeB, 'another user’s rows are untouched');
  const otherVerification = app.sqlite
    .prepare(`SELECT value FROM verification WHERE id = 'verification-other'`)
    .get() as { value: string } | undefined;
  assert.equal(otherVerification?.value, 'not-a-user');

  const after = await app.request('/api/settings', { headers: { cookie: a.cookie } });
  assert.equal(after.status, 401, 'the deleted user’s cookie no longer authenticates');

  const setCookies = res.headers.getSetCookie?.() ?? [];
  const expired = setCookies.find((value) => value.startsWith(`${sessionCookieName(a.cookie)}=`));
  assert.ok(expired, 'the response expires the session cookie');
  assert.match(expired, /Max-Age=0/i);
});

test('a real password-reset token is stored with value = user id and is deleted with the account (S5)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = createTestApp();
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  demote(app.sqlite, a.userId);

  const { createAuth } = await import('../auth/auth.ts');
  const { createDbAuthAccess } = await import('../admin/auth-access.ts');
  const { drizzleAdapter } = await import('better-auth/adapters/drizzle');
  const { schema } = await import('../../db.ts');
  const auth = createAuth(
    { ...app.env, EMAIL_FROM: 'no-reply@app.test', RESEND_API_KEY: 'test-key' } as Parameters<typeof createAuth>[0],
    'https://app.test',
    drizzleAdapter(app.db, { provider: 'sqlite', schema }),
    undefined,
    createDbAuthAccess(app.db, app.env),
  );

  const sent: { to?: string; text?: string }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)) as { to?: string; text?: string });
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  let tokenA = '';
  let tokenB = '';
  try {
    await auth.api.requestPasswordReset({ body: { email: 'ana@example.com' } });
    await auth.api.requestPasswordReset({ body: { email: 'beto@example.com' } });
    tokenA = new URL(sent[0]!.text!.match(/https:\/\/\S+/)![0]).pathname.split('/').pop()!;
    tokenB = new URL(sent[1]!.text!.match(/https:\/\/\S+/)![0]).pathname.split('/').pop()!;
  } finally {
    globalThis.fetch = originalFetch;
  }

  const resetA = app.sqlite
    .prepare('SELECT identifier, value FROM verification WHERE identifier = ?')
    .get(`reset-password:${tokenA}`) as { identifier: string; value: string } | undefined;
  const resetB = app.sqlite
    .prepare('SELECT identifier, value FROM verification WHERE identifier = ?')
    .get(`reset-password:${tokenB}`) as { identifier: string; value: string } | undefined;
  assert.ok(resetA, 'requestPasswordReset stored a verification row for the real token');
  assert.equal(resetA.value, a.userId, 'Better Auth stores the user id as the reset row value');
  assert.equal(resetB?.value, b.userId);

  const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
  assert.equal(res.status, 200);

  const goneA = app.sqlite
    .prepare('SELECT identifier FROM verification WHERE identifier = ?')
    .get(`reset-password:${tokenA}`);
  const keptB = app.sqlite
    .prepare('SELECT value FROM verification WHERE identifier = ?')
    .get(`reset-password:${tokenB}`) as { value: string } | undefined;
  assert.equal(goneA, undefined, 'the deleted user’s real reset token is gone');
  assert.equal(keptB?.value, b.userId, 'another user’s reset token stays');
});

test('a guest is refused with 403 and nothing changes (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { bucket, deleteCalls } = recordingBucket();
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY, DOCUMENTS: bucket as unknown as R2Bucket });
  await app.signUp('ana@example.com', 'password1234', 'Ana');
  const guest = await guestSession(app);
  await seedUserEverywhere(app.sqlite, app.db, guest.userId, 'g');
  await sealBankCredential(app.sqlite, guest.userId, BANK_KEY);
  const before = ownedCounts(app.sqlite, guest.userId);
  const provider = stubProvider(() => json({}));
  try {
    const res = await app.request(
      '/api/user-data/delete',
      deleteRequest(guest.cookie, { password: 'anything', confirmation: 'anything' }),
    );
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as { code: string }).code, 'guest_not_allowed');
    assert.deepEqual(ownedCounts(app.sqlite, guest.userId), before);
    assert.deepEqual(provider.calls, [], 'no bank session is revoked');
    assert.deepEqual(deleteCalls, [], 'no R2 object is deleted');
  } finally {
    provider.restore();
  }
});

test('a confirmation that does not match the email is refused with 400 and counts no attempt (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { bucket, deleteCalls } = recordingBucket();
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY, DOCUMENTS: bucket as unknown as R2Bucket });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await sealBankCredential(app.sqlite, a.userId, BANK_KEY);
  const before = ownedCounts(app.sqlite, a.userId);
  const provider = stubProvider(() => json({}));
  try {
    const res = await app.request(
      '/api/user-data/delete',
      deleteRequest(a.cookie, { password: 'password1234', confirmation: 'otra@example.com' }),
    );
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { code: string }).code, 'email_confirmation_mismatch');
    assert.deepEqual(ownedCounts(app.sqlite, a.userId), before);
    assert.equal(
      rateLimitRow(app.sqlite, a.userId),
      undefined,
      'confirmation failures do not count as password attempts',
    );
    assert.deepEqual(provider.calls, []);
    assert.deepEqual(deleteCalls, []);
  } finally {
    provider.restore();
  }
});

test('a wrong password is refused with 403, counts one attempt, and changes no owned row (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { bucket, deleteCalls } = recordingBucket();
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY, DOCUMENTS: bucket as unknown as R2Bucket });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await sealBankCredential(app.sqlite, a.userId, BANK_KEY);
  const before = ownedCounts(app.sqlite, a.userId);
  const provider = stubProvider(() => json({}));
  try {
    const res = await app.request(
      '/api/user-data/delete',
      deleteRequest(a.cookie, { password: 'wrong-password', confirmation: 'ana@example.com' }),
    );
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as { code: string }).code, 'wrong_password');
    assert.deepEqual(ownedCounts(app.sqlite, a.userId), before);
    assert.deepEqual(provider.calls, []);
    assert.deepEqual(deleteCalls, []);
    assert.equal(rateLimitRow(app.sqlite, a.userId)?.count, 1);
  } finally {
    provider.restore();
  }
});

test('the last super_admin cannot delete itself, and the refusal leaves everything untouched (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { bucket, deleteCalls } = recordingBucket();
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY, DOCUMENTS: bucket as unknown as R2Bucket });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  assert.equal(
    (app.sqlite.prepare('SELECT role FROM user WHERE id = ?').get(a.userId) as { role: string }).role,
    'super_admin',
  );
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await sealBankCredential(app.sqlite, a.userId, BANK_KEY);
  const before = ownedCounts(app.sqlite, a.userId);
  const provider = stubProvider(() => json({}));
  try {
    const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
    assert.equal(res.status, 409);
    const body = (await res.json()) as { code: string; message: string };
    assert.equal(body.code, 'last_super_admin');
    assert.equal(body.message, 'This server needs at least one administrator.');
    assert.deepEqual(ownedCounts(app.sqlite, a.userId), before);
    assert.deepEqual(provider.calls, []);
    assert.deepEqual(deleteCalls, []);
  } finally {
    provider.restore();
  }
});

test('a super_admin with another active super_admin can delete itself (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = createTestApp();
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  app.sqlite.prepare(`UPDATE user SET role = 'super_admin' WHERE id = ?`).run(b.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await seedUserEverywhere(app.sqlite, app.db, b.userId, 'b');
  const beforeB = ownedCounts(app.sqlite, b.userId);

  const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
  assert.equal(res.status, 200);
  assert.equal(ownedCounts(app.sqlite, a.userId).user, 0);
  assert.deepEqual(ownedCounts(app.sqlite, b.userId), beforeB);
  assert.equal(
    (app.sqlite.prepare('SELECT role FROM user WHERE id = ?').get(b.userId) as { role: string }).role,
    'super_admin',
  );
});

test('a banned super_admin does not count as active for the last-super_admin rule (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = createTestApp();
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  app.sqlite.prepare(`UPDATE user SET role = 'super_admin', banned = 1 WHERE id = ?`).run(b.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  const before = ownedCounts(app.sqlite, a.userId);

  const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as { code: string }).code, 'last_super_admin');
  assert.deepEqual(ownedCounts(app.sqlite, a.userId), before);
});

test('five failed passwords are allowed, the sixth attempt in an hour is refused with 429 (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { bucket, deleteCalls } = recordingBucket();
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY, DOCUMENTS: bucket as unknown as R2Bucket });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await sealBankCredential(app.sqlite, a.userId, BANK_KEY);
  const before = ownedCounts(app.sqlite, a.userId);
  const provider = stubProvider(() => json({}));
  try {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await app.request(
        '/api/user-data/delete',
        deleteRequest(a.cookie, { password: 'wrong-password', confirmation: 'ana@example.com' }),
      );
      assert.equal(res.status, 403, `attempt ${attempt}`);
      assert.equal(((await res.json()) as { code: string }).code, 'wrong_password');
      assert.equal(rateLimitRow(app.sqlite, a.userId)?.count, attempt);
    }

    const sixth = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
    assert.equal(sixth.status, 429);
    assert.equal(((await sixth.json()) as { code: string }).code, 'rate_limited');
    assert.equal(rateLimitRow(app.sqlite, a.userId)?.count, 5, 'a refused attempt does not count again');
    assert.deepEqual(ownedCounts(app.sqlite, a.userId), before);
    assert.deepEqual(provider.calls, []);
    assert.deepEqual(deleteCalls, []);
  } finally {
    provider.restore();
  }
});

test('the attempt window resets after an hour (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = createTestApp();
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  demote(app.sqlite, a.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  app.sqlite
    .prepare('INSERT INTO rate_limit (id, key, count, last_request) VALUES (?, ?, 5, ?)')
    .run('rate-delete-a', rateLimitKey(a.userId), Date.now() - 3_600_001);

  const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
  assert.equal(res.status, 200, 'an expired window no longer refuses the attempt');
  assert.equal(ownedCounts(app.sqlite, a.userId).user, 0);
  assert.equal(rateLimitRow(app.sqlite, a.userId), undefined, 'a successful verification clears the counter');
});

test('concurrent wrong-password attempts cannot exceed five per hour, and none answers 500 (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = createTestApp();
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  demote(app.sqlite, a.userId);
  app.sqlite
    .prepare('INSERT INTO rate_limit (id, key, count, last_request) VALUES (?, ?, 4, ?)')
    .run('seed-4', rateLimitKey(a.userId), Date.now());

  const results = await Promise.all(
    Array.from({ length: 6 }, () =>
      app.request(
        '/api/user-data/delete',
        deleteRequest(a.cookie, { password: 'wrong-password', confirmation: 'ana@example.com' }),
      ),
    ),
  );
  assert.deepEqual(
    results.map((r) => r.status).sort(),
    [403, 429, 429, 429, 429, 429],
    'only the one attempt left in the window is evaluated',
  );
  assert.equal(rateLimitRow(app.sqlite, a.userId)?.count, 5);

  // With no counter row yet, a burst must not race two inserts into a 500.
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  demote(app.sqlite, b.userId);
  const burst = await Promise.all(
    Array.from({ length: 8 }, () =>
      app.request(
        '/api/user-data/delete',
        deleteRequest(b.cookie, { password: 'wrong-password', confirmation: 'beto@example.com' }),
      ),
    ),
  );
  assert.deepEqual(burst.map((r) => r.status).sort(), [403, 403, 403, 403, 403, 429, 429, 429]);
});

test('two super_admins deleting at once leave one active super_admin (S6)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  for (const id of [a.userId, b.userId]) {
    app.sqlite.prepare(`UPDATE user SET role = 'super_admin' WHERE id = ?`).run(id);
  }
  // A slow bank revoke keeps A between its guard read and its batch while B deletes itself.
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await sealBankCredential(app.sqlite, a.userId, BANK_KEY);
  const beforeA = ownedCounts(app.sqlite, a.userId);
  const provider = stubProvider(async () => {
    await new Promise((resolve) => setTimeout(resolve, 80));
    return json({});
  });
  try {
    const [resA, resB] = await Promise.all([
      app.request(
        '/api/user-data/delete',
        deleteRequest(a.cookie, { password: 'password1234', confirmation: 'ana@example.com' }),
      ),
      app.request(
        '/api/user-data/delete',
        deleteRequest(b.cookie, { password: 'password1234', confirmation: 'beto@example.com' }),
      ),
    ]);
    assert.equal(resB.status, 200);
    assert.equal(resA.status, 409);
    assert.equal(((await resA.json()) as { code: string }).code, 'last_super_admin');
    assert.deepEqual(ownedCounts(app.sqlite, a.userId), beforeA, 'A keeps every row');
    const remaining = app.sqlite.prepare(`SELECT count(*) AS n FROM user WHERE role = 'super_admin'`).get() as {
      n: number;
    };
    assert.equal(remaining.n, 1);
  } finally {
    provider.restore();
  }
});
