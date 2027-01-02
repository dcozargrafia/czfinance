import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { seedConsent, seedProduct, seedSettings, seedSyncRow } from '../../test/bank-sync-provider.ts';

// Money back reviewed in the inbox (#253): the user says which incomes are refunds.

async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur', 'EUR');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-1', aspspName: 'Openbank' }, [
    { hash: 'hash-main', uid: 'link-main', productId: 'product-eur' },
  ]);
  for (const [id, kind] of [
    ['clothes', 'expense'],
    ['salary', 'income'],
  ] as const)
    app.sqlite
      .prepare('INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, ?, ?, 1)')
      .run(id, ana.userId, id, kind);
  const row = (externalId: string, type: 'income' | 'expense' = 'income') =>
    seedSyncRow(app.sqlite, ana.userId, { linkId: 'link-main', externalId, type, title: externalId });
  const accept = (body: object) =>
    app.request('/api/bank-sync/inbox/accept', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: ana.cookie },
      body: JSON.stringify(body),
    });
  const booked = () =>
    app.sqlite
      .prepare('SELECT title, type, refund, category_id FROM "transaction" ORDER BY title')
      .all()
      .map((line) => ({ ...line }));
  return { row, accept, booked };
}

test('the rows named as refunds are booked as one, in the expense category chosen', async () => {
  const { row, accept, booked } = await user();
  const back = row('ref-back');
  const pay = row('ref-pay');

  const res = await accept({
    rowIds: [back, pay],
    refunds: [back],
    categoryIds: { [back]: 'clothes', [pay]: 'salary' },
  });

  assert.equal(res.status, 200);
  assert.deepEqual(booked(), [
    { title: 'ref-back', type: 'income', refund: 1, category_id: 'clothes' },
    { title: 'ref-pay', type: 'income', refund: 0, category_id: 'salary' },
  ]);
});

test('an expense, a bill or an income category refuses the mark before anything is booked', async () => {
  const { row, accept, booked } = await user();
  const back = row('ref-back');
  const spent = row('ref-spent', 'expense');

  for (const body of [
    { rowIds: [back, spent], refunds: [spent] },
    { rowIds: [back], refunds: [back], bills: { [back]: 'bill-1' } },
    { rowIds: [back], refunds: [back], transfers: { [back]: 'transfer-1' } },
    { rowIds: [back], refunds: [back], categoryIds: { [back]: 'salary' } },
    { rowIds: [back], categoryIds: { [back]: 'clothes' } },
  ])
    assert.equal((await accept(body)).status, 400, JSON.stringify(body));
  assert.deepEqual(booked(), []);
});
