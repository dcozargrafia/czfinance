import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import {
  seedConsent,
  seedProduct,
  seedSettings,
  seedSyncRow,
  syncRows,
  transactionRows,
  transferRows,
} from '../../test/bank-sync-provider.ts';

// Closing through the API the web calls, and the bank inbox, which writes movements of its own.

async function scenario() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-open', 'EUR');
  seedProduct(app.sqlite, ana.userId, 'product-closing', 'EUR');
  const call = async (method: string, path: string, body?: unknown, cookie = ana.cookie) => {
    const res = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { ...app, userId: ana.userId, call };
}

test('the web closes an account, is refused a movement on it, and reopens it', async () => {
  const { call } = await scenario();
  const path = '/api/closing/product/product-closing';
  assert.deepEqual((await call('GET', path)).body.blockers, []);
  assert.equal((await call('POST', `${path}/close`)).status, 200);
  assert.ok((await call('GET', path)).body.closedAt);

  const categories = (await call('POST', '/api/categories', { name: 'Food', kind: 'expense' })).body;
  const movement = {
    type: 'expense',
    amount: 5,
    source: { type: 'product', id: 'product-closing' },
    categoryId: categories.id,
  };
  const refused = await call('POST', '/api/transactions', movement);
  assert.deepEqual([refused.status, refused.body.code], [409, 'source_closed']);

  assert.equal((await call('POST', `${path}/reopen`)).status, 200);
  assert.ok((await call('POST', '/api/transactions', movement)).status < 300);
});

test('a refused close answers every reason, and an unknown source is a 404', async () => {
  const { call, sqlite, userId } = await scenario();
  sqlite.exec(
    `INSERT INTO balance_adjustment (id, user_id, product_id, currency, observed_balance_cents, delta_cents, is_opening, adjusted_at, created_at)
     VALUES ('a', '${userId}', 'product-closing', 'EUR', 1050, 1050, 1, 1, 1)`,
  );
  const refused = await call('POST', '/api/closing/product/product-closing/close');
  assert.deepEqual([refused.status, refused.body.code], [409, 'source_not_closable']);
  assert.deepEqual(refused.body.issues, [{ reason: 'balance', amount: 10.5, currency: 'EUR' }]);
  assert.equal((await call('GET', '/api/closing/nothing/x')).status, 404);
  assert.equal((await call('DELETE', '/api/closing/card/x')).status, 404);
});

test("another user cannot read, close, reopen or delete someone's account", async () => {
  const { call, signUp, sqlite } = await scenario();
  const bob = await signUp('bob@example.com');
  const path = '/api/closing/product/product-closing';
  for (const [method, url] of [
    ['GET', path],
    ['POST', `${path}/close`],
    ['POST', `${path}/reopen`],
    ['DELETE', path],
  ] as const)
    assert.equal((await call(method, url, undefined, bob.cookie)).status, 404);
  assert.equal(sqlite.prepare(`SELECT count(*) AS n FROM product WHERE closed_at IS NULL`).get()!.n, 2);
});

test('the export says when each source was closed', async () => {
  const { call, sqlite } = await scenario();
  await call('POST', '/api/closing/product/product-closing/close');
  const at = Number(sqlite.prepare(`SELECT closed_at AS at FROM product WHERE id = 'product-closing'`).get()!.at);
  const exported = JSON.stringify((await call('GET', '/api/user-data/export')).body);
  assert.ok(exported.includes(`"closedAt":"${new Date(at).toISOString()}"`), exported.slice(0, 400));
});

/** Two halves of a transfer waiting, with the account of the income half closed behind the inbox's back. */
async function inboxScenario() {
  const app = await scenario();
  seedConsent(app.sqlite, app.userId, { id: 'connection-1', aspspName: 'Openbank' }, [
    { hash: 'hash-open', uid: 'link-open', productId: 'product-open' },
    { hash: 'hash-closing', uid: 'link-closing', productId: 'product-closing' },
    { hash: 'hash-free', uid: 'link-free', productId: null },
  ]);
  const row = (linkId: string, type: 'income' | 'expense') =>
    seedSyncRow(app.sqlite, app.userId, { linkId, externalId: `ref-${type}`, type, amountCents: 20000 });
  const expenseRowId = row('link-open', 'expense');
  const incomeRowId = row('link-closing', 'income');
  const close = () => app.sqlite.exec(`UPDATE product SET closed_at = 5 WHERE id = 'product-closing'`);
  return { ...app, expenseRowId, incomeRowId, close };
}

test('the inbox books nothing on a closed account, and its rows keep waiting', async () => {
  const { call, sqlite, expenseRowId, incomeRowId, close } = await inboxScenario();
  const category = (await call('POST', '/api/categories', { name: 'Salary', kind: 'income' })).body;
  close();
  const attempts = [
    await call('POST', '/api/bank-sync/inbox/accept-pair', { expenseRowId, incomeRowId }),
    await call('POST', '/api/bank-sync/inbox/accept-transfer', {
      rowId: expenseRowId,
      otherSide: { type: 'product', id: 'product-closing' },
    }),
    await call('POST', '/api/bank-sync/inbox/accept', {
      rowIds: [incomeRowId],
      categoryIds: { [incomeRowId]: category.id },
    }),
    await call('PATCH', '/api/bank-sync/links/link-free', { productId: 'product-closing' }),
  ];
  assert.deepEqual(
    attempts.map(({ body }) => body.code),
    attempts.map(() => 'source_closed'),
    JSON.stringify(attempts),
  );
  assert.deepEqual([transactionRows(sqlite).length, transferRows(sqlite).length], [0, 0]);
  assert.deepEqual(
    syncRows(sqlite).map(({ status }) => status),
    ['pending', 'pending'],
  );
});

test('a transfer booked from the inbox is not undone once one of its accounts is closed', async () => {
  const { call, sqlite, expenseRowId, incomeRowId, close } = await inboxScenario();
  const { transferId } = (await call('POST', '/api/bank-sync/inbox/accept-pair', { expenseRowId, incomeRowId })).body;
  close();
  const undone = await call('POST', `/api/bank-sync/inbox/transfer/${transferId}/undo`);
  assert.equal(undone.body.code, 'source_closed', JSON.stringify(undone));
  assert.equal(transferRows(sqlite).length, 1);
});
