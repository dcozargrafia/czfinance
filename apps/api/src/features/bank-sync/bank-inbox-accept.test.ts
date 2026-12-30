import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  seedConsent,
  seedMovement,
  seedProduct,
  seedSettings,
  seedSyncRow,
  syncRows,
  transactionRows,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

// S5, S10: accepting staged rows books them through the statement import, once, and says why a row
// was left alone.

type AcceptResult = { accepted: number; skipped: { id: string; reason: string }[] };

/** Ana with a mapped EUR account, an unmapped one, and one mapped to a product of another currency. */
async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur', 'EUR');
  seedProduct(app.sqlite, ana.userId, 'product-cop', 'COP');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-1', aspspName: 'Openbank' }, [
    { hash: 'hash-main', uid: 'link-main', productId: 'product-eur' },
    { hash: 'hash-unmapped', uid: 'link-unmapped', productId: null },
    // The product's currency can change while its rows wait, and a row is in the account's currency.
    { hash: 'hash-cop', uid: 'link-cop', currency: 'EUR', productId: 'product-cop' },
  ]);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

const accept = async (request: ReturnType<typeof createTestApp>['request'], cookie: string, rowIds: string[]) => {
  const res = await request('/api/bank-sync/inbox/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ rowIds }),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as AcceptResult;
};

test('accepting rows books each one on the link’s product with its bank id, and marks it accepted (S5)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const spent = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-spent' });
  const paid = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-paid',
    type: 'income',
    amountCents: 120000,
    bookedOn: '2026-11-21',
    title: 'Nómina',
  });

  assert.deepEqual(await accept(request, cookie, [spent, paid]), { accepted: 2, settledIncomes: [], skipped: [] });

  assert.deepEqual(
    transactionRows(sqlite).map((row) => [row.external_id, row.type, row.amount_cents, row.currency, row.product_id]),
    [
      ['ref-paid', 'income', 120000, 'EUR', 'product-eur'],
      ['ref-spent', 'expense', 4550, 'EUR', 'product-eur'],
    ],
  );
  const flags = sqlite.prepare('select external_id, excluded from "transaction" order by external_id').all() as {
    external_id: string;
    excluded: number;
  }[];
  assert.deepEqual(
    flags.map((row) => [row.external_id, row.excluded]),
    [
      ['ref-paid', 0],
      ['ref-spent', 0],
    ],
  );
  const keys = sqlite
    .prepare(
      `select t.external_id, c.system_key from "transaction" t join category c on c.id = t.category_id order by t.external_id`,
    )
    .all() as { external_id: string; system_key: string }[];
  assert.deepEqual(
    keys.map((row) => [row.external_id, row.system_key]),
    [
      ['ref-paid', 'other_income'],
      ['ref-spent', 'other_expense'],
    ],
  );
  assert.deepEqual(
    syncRows(sqlite).map((row) => [row.external_id, row.status, row.transaction_id === null]),
    [
      ['ref-paid', 'accepted', false],
      ['ref-spent', 'accepted', false],
    ],
  );
  // Each row points at the movement it became.
  const ids = new Map(transactionRows(sqlite).map((row) => [row.external_id, row.id]));
  assert.deepEqual(
    syncRows(sqlite).map((row) => [row.external_id, row.transaction_id, ids.get(row.external_id)]),
    [
      ['ref-paid', ids.get('ref-paid'), ids.get('ref-paid')],
      ['ref-spent', ids.get('ref-spent'), ids.get('ref-spent')],
    ],
  );
});

test('accepting the same rows twice books nothing the second time (S5)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const spent = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-spent' });

  await accept(request, cookie, [spent]);
  assert.deepEqual(await accept(request, cookie, [spent]), {
    accepted: 0,
    settledIncomes: [],
    skipped: [{ id: spent, reason: 'not_pending' }],
  });
  assert.equal(transactionRows(sqlite).length, 1);

  const inbox = (await (await request('/api/bank-sync/inbox', { headers: { cookie } })).json()) as { pending: number };
  assert.equal(inbox.pending, 0);
});

test('a retry after the movement was booked but its row not marked converges instead of calling it a duplicate (S5)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const row = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-spent' });
  await accept(request, cookie, [row]);
  const movementId = transactionRows(sqlite)[0]!.id;
  // What a failure between the import and the mark leaves: the movement exists, the row still waits.
  sqlite.prepare(`update bank_sync_row set status = 'pending', transaction_id = null where id = ?`).run(row);

  assert.deepEqual(await accept(request, cookie, [row]), { accepted: 0, settledIncomes: [], skipped: [] });
  assert.equal(transactionRows(sqlite).length, 1, 'the retry books no second movement');
  assert.deepEqual(
    syncRows(sqlite).map((row) => [row.external_id, row.status, row.transaction_id]),
    [['ref-spent', 'accepted', movementId]],
  );
});

test('a row the user already recorded is reported a duplicate, left pending, and books nothing (S5)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedMovement(sqlite, userId, { productId: 'product-eur', title: 'Compra' });
  const row = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-same', title: 'Compra' });

  assert.deepEqual(await accept(request, cookie, [row]), {
    accepted: 0,
    settledIncomes: [],
    skipped: [{ id: row, reason: 'duplicate' }],
  });
  assert.equal(transactionRows(sqlite).length, 1, 'only the movement the user already had');
  assert.deepEqual(
    syncRows(sqlite).map((row) => [row.external_id, row.status, row.transaction_id]),
    [['ref-same', 'pending', null]],
  );
});

test('a row whose account has no product, or whose product took another currency, is skipped with its reason (S5)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const unmapped = seedSyncRow(sqlite, userId, { linkId: 'link-unmapped', externalId: 'ref-unmapped' });
  const otherCurrency = seedSyncRow(sqlite, userId, { linkId: 'link-cop', externalId: 'ref-cop' });

  assert.deepEqual(await accept(request, cookie, [unmapped, otherCurrency]), {
    accepted: 0,
    settledIncomes: [],
    skipped: [
      { id: unmapped, reason: 'unmapped' },
      { id: otherCurrency, reason: 'currency_mismatch' },
    ],
  });
  assert.equal(transactionRows(sqlite).length, 0);
  assert.deepEqual(
    syncRows(sqlite).map((row) => row.status),
    ['pending', 'pending'],
  );
});

test('a row of another user is not one of the caller’s pending rows (S10)', async () => {
  const { request, sqlite, userId, signUp } = await user();
  const bob = await signUp('bob@example.com');
  seedSettings(sqlite, bob.userId);
  seedProduct(sqlite, bob.userId, 'product-bob', 'EUR');
  seedConsent(sqlite, bob.userId, { id: 'connection-bob', aspspName: 'Banco Santander' }, [
    { hash: 'hash-bob', uid: 'link-bob', productId: 'product-bob' },
  ]);
  const hers = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-ana' });

  assert.deepEqual(await accept(request, bob.cookie, [hers]), {
    accepted: 0,
    settledIncomes: [],
    skipped: [{ id: hers, reason: 'not_pending' }],
  });
  assert.equal(transactionRows(sqlite).length, 0);
  assert.equal(syncRows(sqlite)[0]!.status, 'pending');
});

test('a whole inbox can be accepted at once, past D1’s 100 bound parameters (S5)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  // The user presses "select all" on their bank's 90 days: more rows than D1 takes binds in one statement.
  const rowIds = Array.from({ length: 120 }, (_, index) =>
    seedSyncRow(sqlite, userId, {
      linkId: 'link-main',
      externalId: `ref-${index}`,
      amountCents: 1000 + index,
      bookedOn: '2026-11-20',
      title: `Movimiento ${index}`,
    }),
  );

  assert.deepEqual(await accept(request, cookie, rowIds), { accepted: 120, settledIncomes: [], skipped: [] });
  assert.equal(transactionRows(sqlite).length, 120);
});
