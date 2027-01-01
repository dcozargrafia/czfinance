import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableName } from 'drizzle-orm';
import { BANK_KEY, json, stubProvider } from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';
import {
  deleteRequest,
  ownedCounts,
  recordingBucket,
  sealBankCredential,
  seedUserEverywhere,
  tablesWithUserId,
} from './user-data.fixture.ts';

const { keptOnStartOver, startOverTables } = await import('./delete-owned-rows.ts');

const START_OVER = '/api/user-data/start-over';
const WRONG_PASSWORD = { password: 'wrong-password', confirmation: 'ana@example.com' };

const errorCode = async (res: Response) => ((await res.json()) as { code: string }).code;

/** Ana is the only super admin; Beto is there to prove nobody else's data changes. */
async function setup() {
  const { bucket, deleteCalls } = recordingBucket();
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY, DOCUMENTS: bucket as unknown as R2Bucket });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await seedUserEverywhere(app.sqlite, app.db, b.userId, 'b');
  await sealBankCredential(app.sqlite, a.userId, BANK_KEY);
  return { app, a, b, deleteCalls };
}

test('every table with a user_id is either emptied by starting over or listed as kept', async () => {
  const { app } = await setup();
  const emptied = startOverTables.map((table) => getTableName(table));
  const kept = keptOnStartOver.map((table) => getTableName(table));
  for (const { name } of tablesWithUserId(app.sqlite)) {
    const places = [...emptied, ...kept].filter((table) => table === name).length;
    assert.equal(places, 1, `${name} must be emptied by starting over or listed in keptOnStartOver, and not both`);
  }
});

test('the last super_admin starts over: the data goes, the login stays, and nobody else changes', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, a, b, deleteCalls } = await setup();
  const userRow = () => app.sqlite.prepare('SELECT * FROM user WHERE id = ?').get(a.userId);
  const keptRows = () =>
    keptOnStartOver.map((table) => {
      const name = getTableName(table);
      // A reset token keeps its user in `value`.
      const owner = name === 'verification' ? 'value' : 'user_id';
      return app.sqlite.prepare(`SELECT * FROM "${name}" WHERE ${owner} = ?`).all(a.userId);
    });
  const before = { user: userRow(), kept: keptRows(), a: ownedCounts(app.sqlite, a.userId) };
  const beforeB = ownedCounts(app.sqlite, b.userId);
  assert.equal((before.user as { role: string }).role, 'super_admin');
  const provider = stubProvider(() => json({}));
  try {
    const res = await app.request(START_OVER, deleteRequest(a.cookie));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { startedOver: true });
    assert.deepEqual(res.headers.getSetCookie(), [], 'the session cookie is left alone');
    assert.deepEqual(provider.paths(), ['DELETE /sessions/SECRET-SESSION-a'], 'only the caller’s consent is revoked');
  } finally {
    provider.restore();
  }

  const after = ownedCounts(app.sqlite, a.userId);
  for (const table of startOverTables) {
    const name = getTableName(table);
    assert.ok(before.a[name]! > 0, `the fixture seeds ${name}`);
    assert.equal(after[name], 0, `${name} is empty`);
  }
  assert.deepEqual(userRow(), before.user, 'same user, same role');
  assert.ok(
    before.kept.every((rows) => rows.length > 0),
    'the fixture seeds every kept table',
  );
  assert.deepEqual(keptRows(), before.kept, 'login, MCP clients, bank credentials and push devices are intact');
  assert.deepEqual(ownedCounts(app.sqlite, b.userId), beforeB);
  assert.deepEqual(deleteCalls, [['r2-key-a']]);
});

test('after starting over the same session goes through onboarding again as a new user', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, a } = await setup();
  const provider = stubProvider(() => json({}));
  try {
    assert.equal((await app.request(START_OVER, deleteRequest(a.cookie))).status, 200);
  } finally {
    provider.restore();
  }
  const headers = { cookie: a.cookie, 'content-type': 'application/json' };
  const settings = await app.request('/api/settings', { headers });
  assert.equal(settings.status, 200);
  assert.deepEqual(await settings.json(), { settings: null });

  const onboarding = await app.request('/api/onboarding', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      country: 'ES',
      locale: 'es',
      timezone: 'Europe/Madrid',
      primaryCurrency: 'EUR',
      currencies: [],
    }),
  });
  assert.ok(onboarding.ok, `onboarding answered ${onboarding.status}`);
  const after = ownedCounts(app.sqlite, a.userId);
  assert.equal(after.transaction, 0);
  assert.equal(after.cash_wallet, 1);
  assert.equal(after.user_currency, 1);
});

test('a guest, a wrong email and a wrong password are refused and nothing changes', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, a, b, deleteCalls } = await setup();
  app.sqlite.prepare('UPDATE user SET is_anonymous = 1 WHERE id = ?').run(b.userId);
  const before = [ownedCounts(app.sqlite, a.userId), ownedCounts(app.sqlite, b.userId)];
  const provider = stubProvider(() => json({}));
  try {
    const guest = await app.request(START_OVER, deleteRequest(b.cookie));
    assert.equal(guest.status, 403);
    assert.equal(await errorCode(guest), 'guest_not_allowed');

    const email = await app.request(
      START_OVER,
      deleteRequest(a.cookie, { password: 'password1234', confirmation: 'otra@example.com' }),
    );
    assert.equal(email.status, 400);
    assert.equal(await errorCode(email), 'email_confirmation_mismatch');

    const password = await app.request(START_OVER, deleteRequest(a.cookie, WRONG_PASSWORD));
    assert.equal(password.status, 403);
    assert.equal(await errorCode(password), 'wrong_password');

    assert.deepEqual([ownedCounts(app.sqlite, a.userId), ownedCounts(app.sqlite, b.userId)], before);
    assert.deepEqual(provider.calls, []);
    assert.deepEqual(deleteCalls, []);
  } finally {
    provider.restore();
  }
});

test('starting over and deleting the account share one limit of failed passwords', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, a } = await setup();
  for (const path of [START_OVER, '/api/user-data/delete', START_OVER, '/api/user-data/delete', START_OVER]) {
    assert.equal((await app.request(path, deleteRequest(a.cookie, WRONG_PASSWORD))).status, 403);
  }
  for (const path of [START_OVER, '/api/user-data/delete']) {
    const res = await app.request(path, deleteRequest(a.cookie));
    assert.equal(res.status, 429, path);
    assert.equal(await errorCode(res), 'rate_limited');
  }
});

test('a failing statement rolls everything back and leaves the files', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { app, a, deleteCalls } = await setup();
  const before = ownedCounts(app.sqlite, a.userId);
  app.sqlite.exec(
    `CREATE TRIGGER fail_delete BEFORE DELETE ON user_settings BEGIN SELECT RAISE(ABORT, 'forced batch failure'); END;`,
  );
  const provider = stubProvider(() => json({}));
  try {
    assert.equal((await app.request(START_OVER, deleteRequest(a.cookie))).status, 500);
  } finally {
    provider.restore();
  }
  assert.deepEqual(ownedCounts(app.sqlite, a.userId), before);
  assert.deepEqual(deleteCalls, []);
});

test('POST /api/user-data/start-over answers 401 without a session', async () => {
  const res = await createTestApp().request(START_OVER, deleteRequest(undefined));
  assert.equal(res.status, 401);
});
