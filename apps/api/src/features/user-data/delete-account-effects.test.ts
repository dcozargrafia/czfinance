import assert from 'node:assert/strict';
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

test('a failing statement in the delete batch rolls the whole delete back (S5)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { bucket, deleteCalls } = recordingBucket();
  const app = createTestApp({ DOCUMENTS: bucket as unknown as R2Bucket });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  demote(app.sqlite, a.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await seedUserEverywhere(app.sqlite, app.db, b.userId, 'b');
  const beforeA = ownedCounts(app.sqlite, a.userId);
  const beforeB = ownedCounts(app.sqlite, b.userId);
  app.sqlite.exec(
    `CREATE TRIGGER fail_transaction_delete BEFORE DELETE ON "transaction"
     WHEN old.user_id = '${a.userId}' BEGIN SELECT RAISE(ABORT, 'forced batch failure'); END;`,
  );

  const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
  assert.equal(res.status, 500);
  assert.equal(((await res.json()) as { code: string }).code, 'internal');
  assert.deepEqual(ownedCounts(app.sqlite, a.userId), beforeA, 'every row survives a failed batch');
  assert.deepEqual(ownedCounts(app.sqlite, b.userId), beforeB);
  assert.deepEqual(deleteCalls, [], 'R2 is not touched when the batch failed');
});

test('each stored bank session is revoked before the delete, once, with a best-effort failure (S7)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  demote(app.sqlite, a.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await seedUserEverywhere(app.sqlite, app.db, b.userId, 'b');
  await sealBankCredential(app.sqlite, a.userId, BANK_KEY);
  const beforeB = ownedCounts(app.sqlite, b.userId);
  const provider = stubProvider(() => json({}));
  try {
    const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
    assert.equal(res.status, 200);
    assert.deepEqual(
      provider.paths(),
      ['DELETE /sessions/SECRET-SESSION-a'],
      'only the deleted user’s session is revoked, in one call',
    );
    assert.equal(ownedCounts(app.sqlite, a.userId).user, 0);
    assert.deepEqual(ownedCounts(app.sqlite, b.userId), beforeB);
  } finally {
    provider.restore();
  }
});

test('a provider failure during revoke is logged and the account is still deleted (S7)', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  demote(app.sqlite, a.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await sealBankCredential(app.sqlite, a.userId, BANK_KEY);
  const provider = stubProvider(() => {
    throw new Error('bank unreachable');
  });
  try {
    const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
    assert.equal(res.status, 200);
    assert.equal(ownedCounts(app.sqlite, a.userId).user, 0);
    assert.deepEqual(provider.paths(), ['DELETE /sessions/SECRET-SESSION-a']);
    assert.ok(
      log.mock.calls.some(
        (call) =>
          (JSON.parse(String(call.arguments[0])) as { event: string }).event === 'bank_sync.session_revoke_failed',
      ),
    );
    assert.ok(!JSON.stringify(log.mock.calls).includes('SECRET-SESSION-a'), 'no session id reaches a log');
  } finally {
    provider.restore();
  }
});

test('the caller’s R2 keys are deleted in one call after the batch (S7)', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { bucket, deleteCalls } = recordingBucket();
  const app = createTestApp({ DOCUMENTS: bucket as unknown as R2Bucket });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  const b = await app.signUp('beto@example.com', 'password1234', 'Beto');
  demote(app.sqlite, a.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');
  await seedUserEverywhere(app.sqlite, app.db, b.userId, 'b');
  app.sqlite
    .prepare(
      `INSERT INTO document (id, user_id, product_id, name, content_type, size_bytes, r2_key, created_at)
       SELECT 'doc-a-extra', ?, product_id, 'extra.pdf', 'application/pdf', 10, 'r2-key-a-extra', 1000
       FROM document WHERE id = 'doc-a'`,
    )
    .run(a.userId);

  const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
  assert.equal(res.status, 200);
  assert.equal(deleteCalls.length, 1, 'one R2 delete call for the whole account');
  const keys = deleteCalls[0];
  assert.ok(Array.isArray(keys), 'R2 delete receives the array of keys');
  assert.deepEqual([...keys].sort(), ['r2-key-a', 'r2-key-a-extra']);
  assert.ok(!keys.includes('r2-key-b'));
  assert.equal(ownedCounts(app.sqlite, a.userId).user, 0);
});

test('an R2 failure is logged without keys and the answer is still 200 (S7)', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const failingBucket = {
    put: async () => null,
    get: async () => null,
    delete: async () => {
      throw new Error('R2 is down');
    },
  };
  const app = createTestApp({ DOCUMENTS: failingBucket as unknown as R2Bucket });
  const a = await app.signUp('ana@example.com', 'password1234', 'Ana');
  demote(app.sqlite, a.userId);
  await seedUserEverywhere(app.sqlite, app.db, a.userId, 'a');

  const res = await app.request('/api/user-data/delete', deleteRequest(a.cookie));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { deleted: true });
  assert.equal(ownedCounts(app.sqlite, a.userId).user, 0);
  const serialized = JSON.stringify(log.mock.calls);
  assert.ok(serialized.includes('user_data.documents_delete_failed'), 'the R2 failure is logged');
  assert.ok(!serialized.includes('r2-key-a'), 'no R2 key reaches a log');
});

test('POST /api/user-data/delete answers 401 without a session', async () => {
  const { request } = createTestApp();
  const res = await request('/api/user-data/delete', deleteRequest(undefined));
  assert.equal(res.status, 401);
  assert.equal(((await res.json()) as { code: string }).code, 'unauthorized');
});
