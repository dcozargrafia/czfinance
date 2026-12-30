import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  json,
  movementOf,
  seedConsent,
  seedMovement,
  seedProduct,
  seedSettings,
  seedSyncRow,
  stored,
  stubProvider,
  syncRows,
  transactionRows,
  transactionsPage,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

const { deleteTransaction } = await import('../transactions/delete-transaction.ts');
const { syncBankAccounts } = await import('./sync-bank-accounts.ts');

// #207: deleting a movement accepted from the inbox never loses the bank's charge.

const NOW = new Date('2026-11-30T13:17:00Z');

/** Ana with one synced charge waiting in the inbox, from a bank that sends the same charge every time. */
async function setup(t: { after: (fn: () => void) => void }) {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId);
  seedProduct(app.sqlite, userId, 'account');
  await connectCredentials(app.request, cookie);
  seedConsent(app.sqlite, userId, { id: 'connection' }, [{ hash: 'hash', uid: 'uid', productId: 'account' }]);
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid/transactions' ? transactionsPage([movementOf()]) : json({}, 200),
  );
  t.after(provider.restore);

  const get = async (path: string) => (await app.request(`/api${path}`, { headers: { cookie } })).json();
  const post = async (path: string, body: object) => (await app.request(`/api${path}`, stored(cookie, body))).json();
  const sync = () => syncBankAccounts(app.db, userId, BANK_KEY, NOW);
  const row = () => syncRows(app.sqlite)[0]!;
  const accept = () => post('/bank-sync/inbox/accept', { rowIds: [row().id] });
  const dismiss = () => post('/bank-sync/inbox/dismiss', { rowIds: [row().id] });
  const pending = async () => ((await get('/bank-sync/inbox')) as { pending: number }).pending;
  const movements = () => transactionRows(app.sqlite);
  const remove = async (id: string) => {
    const res = await app.request(`/api/transactions/${id}`, { method: 'DELETE', headers: { cookie } });
    return { status: res.status, body: (await res.json()) as { backInInbox?: boolean } };
  };
  await sync();
  return { ...app, userId, cookie, get, post, sync, row, accept, dismiss, pending, movements, remove };
}

test('the charge of a deleted movement waits in the inbox and can be accepted again', async (t) => {
  const s = await setup(t);
  await s.accept();
  const { body } = await s.remove(s.movements()[0]!.id);

  assert.equal(body.backInInbox, true);
  assert.equal(await s.pending(), 1);
  assert.deepEqual(await s.accept(), { accepted: 1, settledIncomes: [], skipped: [] });
  assert.deepEqual(
    s.movements().map((movement) => movement.external_id),
    ['ref-1'],
  );
});

test('the list says before deleting that the charge goes back to the inbox', async (t) => {
  const s = await setup(t);
  await s.accept();
  const [listed] = (await s.get('/transactions')) as { bankCharge: string | null }[];
  assert.equal(listed!.bankCharge, 'inbox');
});

test('a charge sent back and dismissed stays out on every later sync', async (t) => {
  const s = await setup(t);
  await s.accept();
  await s.remove(s.movements()[0]!.id);
  await s.sync();
  assert.equal(await s.pending(), 1);

  await s.dismiss();
  await s.sync();
  assert.equal(await s.pending(), 0);
  assert.equal(syncRows(s.sqlite).length, 1);
});

test('with the bank disconnected the movement goes and nothing waits in the inbox', async (t) => {
  const s = await setup(t);
  await s.accept();
  s.sqlite.exec('delete from bank_connection');
  const [listed] = (await s.get('/transactions')) as { bankCharge: string | null }[];
  assert.equal(listed!.bankCharge, 'lost');
  const { status, body } = await s.remove(s.movements()[0]!.id);
  assert.deepEqual([status, body.backInInbox, s.movements().length, await s.pending()], [200, false, 0, 0]);
});

test('an edited movement sends back the charge as the bank sent it', async (t) => {
  const s = await setup(t);
  await s.accept();
  const id = s.movements()[0]!.id;
  await s.request(`/api/transactions/${id}`, stored(s.cookie, { amount: 20, title: 'Dinner' }, 'PATCH'));
  await s.remove(id);
  await s.accept();
  assert.deepEqual(
    s.movements().map((movement) => [movement.amount_cents, movement.title]),
    [[4550, 'Compra']],
  );
});

test('a movement written by hand or imported from a statement leaves the inbox alone', async (t) => {
  const s = await setup(t);
  seedMovement(s.sqlite, s.userId, { id: 'hand', productId: 'account', amountCents: 100 });
  const rows = [{ type: 'expense', amount: 45.5, occurredAt: '2026-11-20', title: 'Compra' }];
  await s.post('/transactions/import', { source: { type: 'product', id: 'account' }, rows, dryRun: false });
  await s.dismiss();
  const listed = (await s.get('/transactions')) as { id: string; bankCharge: string | null }[];
  assert.deepEqual(
    listed.map((item) => item.bankCharge),
    [null, null],
  );
  for (const { id } of listed) assert.equal((await s.remove(id)).body.backInInbox, false);
  assert.equal(s.row().status, 'dismissed');
});

test('a charge also imported from a statement comes back as already recorded, and books nothing twice', async (t) => {
  const s = await setup(t);
  await s.accept();
  const id = s.movements()[0]!.id;
  seedMovement(s.sqlite, s.userId, { id: 'copy', productId: 'account', title: 'Compra' });
  await s.remove(id);
  const { groups } = (await s.get('/bank-sync/inbox')) as { groups: { rows: { duplicate: boolean }[] }[] };
  assert.equal(groups[0]!.rows[0]!.duplicate, true);
  await s.accept();
  assert.deepEqual(
    s.movements().map((movement) => movement.id),
    ['copy'],
  );
});

test('a movement restored from a transfer still sends its charge back', async (t) => {
  const s = await setup(t);
  seedProduct(s.sqlite, s.userId, 'savings');
  await s.accept();
  const { id } = s.movements()[0]!;
  const otherSide = { type: 'product', id: 'savings' };
  const converted = (await s.post('/transfers/convert', { transactionId: id, otherSide })) as { transferId: string };
  await s.post(`/transfers/${converted.transferId}/undo-conversion`, {});
  assert.equal((await s.remove(id)).body.backInInbox, true);
  assert.equal(await s.pending(), 1);
});

test('the charges of two accounts deleted by mistake are suggested as one transfer again', async (t) => {
  const s = await setup(t);
  seedProduct(s.sqlite, s.userId, 'savings');
  seedConsent(s.sqlite, s.userId, { id: 'other' }, [{ hash: 'other', uid: 'uid-other', productId: 'savings' }]);
  const income = seedSyncRow(s.sqlite, s.userId, { linkId: 'uid-other', externalId: 'ref-2', type: 'income' });
  await s.post('/bank-sync/inbox/accept', { rowIds: [s.row().id, income] });
  for (const { id } of s.movements()) await s.remove(id);
  const { pairs } = (await s.get('/bank-sync/inbox')) as { pairs: object[] };
  assert.equal(pairs.length, 1);
});

test('two deletes at once send the charge back once, and never take back one accepted since', async (t) => {
  const s = await setup(t);
  await s.accept();
  const id = s.movements()[0]!.id;
  await Promise.allSettled([deleteTransaction(s.db, s.userId, id), deleteTransaction(s.db, s.userId, id)]);
  assert.equal(await s.pending(), 1);
  await s.accept();
  assert.equal((await s.remove(id)).status, 404);
  assert.deepEqual([s.row().status, s.movements().length], ['accepted', 1]);
});

test('another user can neither delete the movement nor send its charge back', async (t) => {
  const s = await setup(t);
  await s.accept();
  const other = await s.signUp('beto@example.com');
  await assert.rejects(deleteTransaction(s.db, other.userId, s.movements()[0]!.id), { code: 'transaction_not_found' });
  assert.equal(s.row().status, 'accepted');
});
