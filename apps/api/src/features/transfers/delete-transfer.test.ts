import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Hono } from 'hono';
import type { AppEnv } from '../../app-env.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { onError } = await import('../../shared/http.ts');
const { createTransfer } = await import('./create-transfer.ts');
const { deleteTransfer } = await import('./delete-transfer.ts');
const { listTransfers } = await import('./list-transfers.ts');
const { transfersRoutes } = await import('./transfers.routes.ts');
const { getBalances } = await import('../balances/get-balances.ts');
const { createTransaction } = await import('../transactions/create-transaction.ts');

const seed = (sqlite: DatabaseSync) => {
  seedCardUser(sqlite);
  sqlite.exec(
    `INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet-1', '${USER_ID}', 'Cash', 'COP', 1)`,
  );
};

const leftoverRows = (sqlite: DatabaseSync, id: string) =>
  sqlite.prepare('SELECT id FROM `transaction` WHERE transfer_id = ?').all(id);

const setup = () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  return { sqlite, db: createDb(d1) };
};

// A transfer with a fee: the transfer plus the expense entry it links on the origin.
const seededTransfer = (db: ReturnType<typeof createDb>) =>
  createTransfer(db, USER_ID, {
    from: { type: 'product', id: 'product-1' },
    to: { type: 'cash_wallet', id: 'wallet-1' },
    amount: 100,
    fee: 5,
  });

test('deleting a transfer moves both balances back and takes its fee entry with it', async () => {
  const { sqlite, db } = setup();

  const before = await getBalances(db, USER_ID);
  const { id } = await seededTransfer(db);
  assert.notDeepEqual(await getBalances(db, USER_ID), before);
  assert.equal((await listTransfers(db, USER_ID, {})).length, 1);

  await deleteTransfer(db, USER_ID, id);

  assert.deepEqual(await getBalances(db, USER_ID), before);
  assert.equal((await listTransfers(db, USER_ID, {})).length, 0);
  assert.deepEqual(leftoverRows(sqlite, id), []);
});

test('an in-transit transfer gives the origin back and clears what was in transit', async () => {
  const { db } = setup();
  const before = await getBalances(db, USER_ID);
  const { id } = await createTransfer(db, USER_ID, {
    from: { type: 'product', id: 'product-1' },
    to: { type: 'cash_wallet', id: 'wallet-1' },
    amount: 100,
    inTransit: true,
  });
  assert.equal((await getBalances(db, USER_ID)).inTransit.length, 1);

  await deleteTransfer(db, USER_ID, id);

  assert.deepEqual(await getBalances(db, USER_ID), before);
});

test('a card payment with a fee leaves the debt and the origin exactly as they were', async () => {
  const { db } = setup();
  await createTransaction(db, USER_ID, {
    type: 'expense',
    amount: 500,
    source: { type: 'card', id: 'card-1' },
    categoryId: 'category-1',
  });
  const before = await getBalances(db, USER_ID);

  const { id } = await createTransfer(db, USER_ID, {
    from: { type: 'product', id: 'product-1' },
    to: { type: 'card', id: 'card-1' },
    amount: 200,
    fee: 10,
  });
  assert.equal((await getBalances(db, USER_ID)).creditCards.find((c) => c.ref.id === 'card-1')?.totalCents, 30_000);

  await deleteTransfer(db, USER_ID, id);

  assert.deepEqual(await getBalances(db, USER_ID), before);
});

test('paying foreign card debt takes its FX entry with the transfer', async () => {
  const { sqlite, db } = setup();
  sqlite.exec(`INSERT INTO user_currency (user_id, code, created_at) VALUES ('${USER_ID}', 'USD', 1)`);
  await createTransaction(db, USER_ID, {
    type: 'expense',
    amount: 25,
    source: { type: 'card', id: 'card-1' },
    currency: 'USD',
    primaryAmount: 1000,
    categoryId: 'category-1',
  });
  const before = await getBalances(db, USER_ID);

  const { id, fxDifference } = await createTransfer(db, USER_ID, {
    from: { type: 'product', id: 'product-1' },
    to: { type: 'card', id: 'card-1' },
    amount: 1200,
    receivedAmount: 25,
    debtCurrency: 'USD',
    fee: 3,
  });
  assert.equal(fxDifference, 200);
  assert.deepEqual((await getBalances(db, USER_ID)).creditCards.find((c) => c.ref.id === 'card-1')?.debts, []);

  await deleteTransfer(db, USER_ID, id);

  assert.deepEqual(await getBalances(db, USER_ID), before);
  assert.deepEqual(leftoverRows(sqlite, id), []);
});

test('deleting the same transfer twice reports it is gone and changes nothing', async () => {
  const { db } = setup();
  const { id } = await seededTransfer(db);
  await deleteTransfer(db, USER_ID, id);
  const after = await getBalances(db, USER_ID);

  await assert.rejects(deleteTransfer(db, USER_ID, id), { code: 'transfer_not_found' });

  assert.deepEqual(await getBalances(db, USER_ID), after);
});

test("another user's transfer is not found and stays", async () => {
  const { sqlite, db } = setup();
  const { id } = await seededTransfer(db);

  await assert.rejects(deleteTransfer(db, 'user-2', id), { code: 'transfer_not_found' });

  assert.equal((await listTransfers(db, USER_ID, {})).length, 1);
  assert.equal(leftoverRows(sqlite, id).length, 1);
});

test('the route deletes by id, answers 404 for a foreign one and 401 without a session', async () => {
  const { db } = setup();
  const { id } = await seededTransfer(db);
  const app = new Hono<AppEnv>()
    .use(async (c, next) => {
      c.set('db', db);
      c.set('locale', 'en');
      const who = c.req.header('x-test-user');
      c.set('sessionAuth', {
        api: { getSession: async () => (who ? { user: { id: who }, session: { id: 'session' } } : null) },
      } as never);
      await next();
    })
    .route('/api/transfers', transfersRoutes)
    .onError(onError);
  const remove = (path: string, who?: string) =>
    app.request(path, { method: 'DELETE', headers: who ? { 'x-test-user': who } : {} });

  assert.equal((await remove(`/api/transfers/${id}`)).status, 401);

  const foreign = await remove(`/api/transfers/${id}`, 'user-2');
  assert.equal(foreign.status, 404);
  assert.equal(((await foreign.json()) as { code: string }).code, 'transfer_not_found');

  const own = await remove(`/api/transfers/${id}`, USER_ID);
  assert.deepEqual(await own.json(), { id, deleted: true, reopenedOn: null, backInInbox: false });
  assert.deepEqual(await (await app.request('/api/transfers', { headers: { 'x-test-user': USER_ID } })).json(), []);
});

/** The consent, its account, and the rows that point at a transfer: what a transfer booked from the inbox is. */
const seedInboxRows = (sqlite: DatabaseSync, transferId: string) => {
  sqlite.exec(`
    INSERT INTO bank_connection (id, user_id, aspsp_name, aspsp_country, status, created_at)
    VALUES ('connection-1', '${USER_ID}', 'Openbank', 'ES', 'active', 1);
    INSERT INTO bank_account_link (id, user_id, connection_id, identification_hash, eb_account_uid, currency)
    VALUES ('link-1', '${USER_ID}', 'connection-1', 'hash-1', 'uid-1', 'COP'),
           ('link-2', '${USER_ID}', 'connection-1', 'hash-2', 'uid-2', 'COP');
    INSERT INTO bank_sync_row (id, user_id, link_id, external_id, type, amount_cents, booked_on, status, transfer_id, created_at)
    VALUES
      ('row-in', '${USER_ID}', 'link-2', 'ref-in', 'income', 10000, '2026-11-21', 'accepted', '${transferId}', 1),
      ('row-out', '${USER_ID}', 'link-1', 'ref-out', 'expense', 10000, '2026-11-20', 'accepted', '${transferId}', 1);
    UPDATE transfer SET bank_lines = json_array(
      json_object('side', 'from', 'day', '2026-11-20', 'amountCents', 10000, 'title', NULL, 'description', NULL,
        'hasBankId', json('true'), 'booked', json('true'))) WHERE id = '${transferId}';
  `);
};

const syncRowRows = (sqlite: DatabaseSync) =>
  (
    sqlite.prepare('select id, status, transfer_id from bank_sync_row order by id').all() as {
      id: string;
      status: string;
      transfer_id: string | null;
    }[]
  ).map((row) => ({ ...row }));

test('deleting a transfer the inbox booked is refused, and the transfer and its rows stay untouched', async () => {
  const { sqlite, db } = setup();
  const { id } = await seededTransfer(db);
  seedInboxRows(sqlite, id);
  const transfersBefore = await listTransfers(db, USER_ID, {});

  // Undoing puts the rows back in the inbox; deleting would leave them accepted, unlinked and booked nowhere.
  await assert.rejects(deleteTransfer(db, USER_ID, id), { code: 'transfer_from_inbox_use_undo' });

  assert.deepEqual(await listTransfers(db, USER_ID, {}), transfersBefore, 'the transfer is still there');
  assert.equal(leftoverRows(sqlite, id).length, 1, 'its fee entry stays with it too');
  assert.deepEqual(syncRowRows(sqlite), [
    { id: 'row-in', status: 'accepted', transfer_id: id },
    { id: 'row-out', status: 'accepted', transfer_id: id },
  ]);
});

test('a transfer no inbox row points at deletes exactly as it did before the guard', async () => {
  const { sqlite, db } = setup();
  const { id } = await seededTransfer(db);

  await deleteTransfer(db, USER_ID, id);

  assert.equal((await listTransfers(db, USER_ID, {})).length, 0);
  assert.deepEqual(leftoverRows(sqlite, id), []);
});
