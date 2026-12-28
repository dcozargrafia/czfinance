import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { seedProduct, seedSettings, stored } from '../../test/bank-sync-provider.ts';

const { createRecurringTransfer } = await import('./create-recurring-transfer.ts');
const { deleteTransfer } = await import('../transfers/delete-transfer.ts');

// #173: the same undo as a bill, for the transfers that repeat.

const DUE = '2026-11-10';
const NEXT = '2026-12-10';

async function setup() {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId);
  for (const id of ['account', 'savings']) seedProduct(app.sqlite, userId, id);
  const { currency } = app.sqlite.prepare("select currency from product where id = 'account'").get() as {
    currency: string;
  };
  const { id } = await createRecurringTransfer(app.db, userId, {
    name: 'Savings',
    amountCents: 5000,
    currency,
    from: { type: 'product', id: 'account' },
    to: { type: 'product', id: 'savings' },
    frequency: 'monthly',
    startsOn: DUE,
  });
  const post = async (action: string, body: object = {}) => {
    const res = await app.request(`/api/recurring-transfers/${id}/${action}`, stored(cookie, body));
    return { status: res.status, body: (await res.json()) as { transferId: string; skippedOn: string } };
  };
  const dueOn = () =>
    (app.sqlite.prepare('select next_due_on as due from recurring_transfer').get() as { due: string }).due;
  const transfers = () => (app.sqlite.prepare('select count(*) as n from transfer').get() as { n: number }).n;
  const get = async (path: string) => (await app.request(`/api${path}`, { headers: { cookie } })).json();
  const remove = (transferId: string) => deleteTransfer(app.db, userId, transferId);
  return { ...app, userId, post, dueOn, transfers, get, remove };
}

test('a skipped transfer waits again with its date, once', async () => {
  const s = await setup();
  assert.equal((await s.post('skip')).body.skippedOn, DUE);
  const [listed] = (await s.get('/recurring-transfers')) as { undoableSkip: string }[];
  assert.equal(listed!.undoableSkip, DUE);
  assert.equal((await s.post('undo-skip', { dueOn: DUE })).status, 200);
  assert.equal(s.dueOn(), DUE);
  assert.equal((await s.post('undo-skip', { dueOn: DUE })).status, 409);
});

test('deleting a confirmed transfer puts its due date back and leaves nothing behind', async () => {
  const s = await setup();
  const { transferId } = (await s.post('confirm')).body;
  const [listed] = (await s.get('/transfers')) as { reopensDueOn: string }[];
  assert.equal(listed!.reopensDueOn, DUE);
  assert.equal((await s.remove(transferId)).reopenedOn, DUE);
  assert.deepEqual([s.dueOn(), s.transfers()], [DUE, 0]);
});

test('only the last date settled goes back', async () => {
  const s = await setup();
  const first = (await s.post('confirm')).body.transferId;
  await s.post('skip');
  assert.equal((await s.remove(first)).reopenedOn, null);
  assert.equal(s.dueOn(), '2027-01-10');
  assert.equal((await s.post('undo-skip', { dueOn: NEXT })).status, 200);
  assert.equal(s.dueOn(), NEXT);
});

test('another user cannot undo the skip', async () => {
  const s = await setup();
  await s.post('skip');
  const other = await s.signUp('beto@example.com');
  const { id } = s.sqlite.prepare('select id from recurring_transfer').get() as { id: string };
  const res = await s.request(`/api/recurring-transfers/${id}/undo-skip`, stored(other.cookie, { dueOn: DUE }));
  assert.equal(res.status, 404);
  assert.equal(s.dueOn(), NEXT);
});
