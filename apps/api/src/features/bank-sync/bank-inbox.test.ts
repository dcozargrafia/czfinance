import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  seedConsent,
  seedMovement,
  seedProduct,
  seedSettings,
  seedSyncRow,
  transactionRows,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

// S5, S6, S12: what waits in the review inbox, grouped by the account it came from, and what the
// transfer suggestion makes of it. Nothing here writes a movement.

type Inbox = {
  pending: number;
  groups: {
    linkId: string;
    bank: string;
    displayName: string | null;
    ibanLast4: string | null;
    productId: string | null;
    currency: string;
    rows: {
      id: string;
      type: 'income' | 'expense';
      amountCents: number;
      currency: string;
      bookedOn: string;
      title: string | null;
      description: string | null;
      duplicate: boolean;
      possibleDuplicate: boolean;
      pairRowId: string | null;
      absorbedInto: { transferId: string; bank: string } | null;
      suggestedCategoryId: string | null;
      suggestedTitle: string | null;
    }[];
  }[];
  pairs: Pair[];
};

type Pair = {
  expenseRowId: string;
  incomeRowId: string;
  amountCents: number;
  currency: string;
  from: { bank: string; ibanLast4: string | null };
  to: { bank: string; ibanLast4: string | null };
};

/** Ana with two banks, each account mapped to its own EUR product. */
async function twoBanks() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-openbank', 'EUR');
  seedProduct(app.sqlite, ana.userId, 'product-caixabank', 'EUR');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-openbank', aspspName: 'Openbank' }, [
    { hash: 'hash-openbank', uid: 'link-openbank', productId: 'product-openbank' },
  ]);
  seedConsent(app.sqlite, ana.userId, { id: 'connection-caixabank', aspspName: 'CaixaBank' }, [
    { hash: 'hash-caixabank', uid: 'link-caixabank', productId: 'product-caixabank' },
  ]);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

const inbox = async (request: ReturnType<typeof createTestApp>['request'], cookie: string) => {
  const res = await request('/api/bank-sync/inbox', { headers: { cookie } });
  assert.equal(res.status, 200);
  return (await res.json()) as Inbox;
};

test('the inbox lists the pending movements of each account with the day, the amount and the text (S5, S12)', async () => {
  const { request, cookie, sqlite, userId } = await twoBanks();
  const spent = seedSyncRow(sqlite, userId, { linkId: 'link-openbank', externalId: 'ref-spent' });
  seedSyncRow(sqlite, userId, {
    linkId: 'link-openbank',
    externalId: 'ref-payroll',
    type: 'income',
    amountCents: 120000,
    bookedOn: '2026-11-21',
    title: 'Nómina',
  });
  seedSyncRow(sqlite, userId, {
    linkId: 'link-caixabank',
    externalId: 'ref-cash',
    title: 'Cajero',
    description: 'Calle 5',
  });
  // Dismissed rows left the inbox for good, and accepted ones became movements.
  seedSyncRow(sqlite, userId, { linkId: 'link-openbank', externalId: 'ref-gone', status: 'dismissed' });

  const view = await inbox(request, cookie);

  assert.equal(view.pending, 3);
  assert.deepEqual(
    view.groups.map((group) => [group.bank, group.ibanLast4, group.productId, group.rows.length]),
    [
      ['CaixaBank', '1332', 'product-caixabank', 1],
      ['Openbank', '1332', 'product-openbank', 2],
    ],
  );
  assert.deepEqual(view.groups[1]!.rows[0], {
    id: spent,
    type: 'expense',
    amountCents: 4550,
    currency: 'EUR',
    bookedOn: '2026-11-20',
    title: 'Compra',
    statementFullText: null,
    description: null,
    duplicate: false,
    possibleDuplicate: false,
    bills: [],
    transfers: [],
    pairRowId: null,
    absorbedInto: null,
    suggestedCategoryId: null,
    suggestedTitle: null,
  });
  assert.equal(view.groups[1]!.rows[1]!.type, 'income');
  assert.equal(view.groups[0]!.rows[0]!.description, 'Calle 5');
  assert.deepEqual(view.pairs, []);

  const count = await (await request('/api/bank-sync/inbox/count', { headers: { cookie } })).json();
  assert.deepEqual(count, { pending: 3 });
});

test('a row the user already recorded is flagged a duplicate, and only looks like one when nothing says so (S5)', async () => {
  const { request, cookie, sqlite, userId } = await twoBanks();
  // Entered by hand, the way the CSV or the manual form records a movement.
  seedMovement(sqlite, userId, { productId: 'product-openbank', title: 'Compra' });
  seedSyncRow(sqlite, userId, { linkId: 'link-openbank', externalId: 'ref-same', title: 'Compra' });
  // Nothing both rows carry names the movement, so it is only a possible duplicate.
  seedSyncRow(sqlite, userId, { linkId: 'link-openbank', externalId: 'ref-unknown', title: null });

  const view = await inbox(request, cookie);

  const rows = view.groups[0]!.rows;
  const same = rows.find((row) => row.title === 'Compra')!;
  const unknown = rows.find((row) => row.title === null)!;
  assert.deepEqual([same.duplicate, same.possibleDuplicate], [true, false]);
  assert.deepEqual([unknown.duplicate, unknown.possibleDuplicate], [false, true]);
  assert.equal(transactionRows(sqlite).length, 1, 'the preview writes no movement');
  assert.equal(view.pending, 2, 'a duplicate waits in the inbox until it is dismissed');
});

/**
 * Counts the statements that create a system category, so the test can tell one creation from one per
 * account: two of them at once is the race the fake database serializes away but D1 may not.
 */
function countCategoryInserts(d1: D1Database) {
  const prepared = d1.prepare.bind(d1);
  let count = 0;
  d1.prepare = ((sql: string) => {
    if (/^insert into "category"/.test(sql)) count += 1;
    return prepared(sql);
  }) as D1Database['prepare'];
  return () => count;
}

test('a first visit with several accounts resolves the system category once and keeps every verdict (S12)', async () => {
  const { request, cookie, sqlite, userId, d1 } = await twoBanks();
  // Nothing recorded on Openbank yet; the user already has the CaixaBank movement by hand.
  seedMovement(sqlite, userId, { productId: 'product-caixabank', title: 'Cajero' });
  seedSyncRow(sqlite, userId, { linkId: 'link-openbank', externalId: 'ref-spent', title: 'Compra' });
  seedSyncRow(sqlite, userId, { linkId: 'link-caixabank', externalId: 'ref-same', title: 'Cajero' });
  const systemCategories = () =>
    (
      sqlite.prepare('select system_key from category where system_key is not null').all() as { system_key: string }[]
    ).map((row) => row.system_key);
  assert.deepEqual(systemCategories(), []);
  const categoryInserts = countCategoryInserts(d1);

  const view = await inbox(request, cookie);

  // One system category, the one the expense rows name, created once for the whole request.
  assert.deepEqual(systemCategories(), ['other_expense']);
  assert.equal(categoryInserts(), 1);
  assert.deepEqual(
    view.groups.flatMap((group) => group.rows.map((row) => [row.title, row.duplicate, row.possibleDuplicate])),
    [
      ['Cajero', true, false],
      ['Compra', false, false],
    ],
  );
  assert.equal(transactionRows(sqlite).length, 1, 'the preview writes no movement');
});

test('two halves of the same transfer are suggested, never paired silently (S6)', async () => {
  const { request, cookie, sqlite, userId } = await twoBanks();
  const expense = seedSyncRow(sqlite, userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
    amountCents: 20000,
    title: 'Transferencia emitida',
  });
  const income = seedSyncRow(sqlite, userId, {
    linkId: 'link-caixabank',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 20000,
    bookedOn: '2026-11-21',
    title: 'Transferencia recibida',
  });
  // The same amount on the same account is not a transfer between accounts.
  seedSyncRow(sqlite, userId, { linkId: 'link-openbank', externalId: 'ref-own', type: 'income', amountCents: 20000 });

  const view = await inbox(request, cookie);

  const expected = {
    expenseRowId: expense,
    incomeRowId: income,
    amountCents: 20000,
    currency: 'EUR',
    from: { bank: 'Openbank', ibanLast4: '1332' },
    to: { bank: 'CaixaBank', ibanLast4: '1332' },
    recorded: null,
  };
  assert.deepEqual(view.pairs, [expected]);
  const paired = view.groups.flatMap((group) => group.rows).filter((row) => row.pairRowId !== null);
  assert.deepEqual(Object.fromEntries(paired.map((row) => [row.id, row.pairRowId])), {
    [expense]: income,
    [income]: expense,
  });
  assert.deepEqual(sqlite.prepare('select pair_row_id from bank_sync_row where pair_row_id is not null').all(), []);

  assert.deepEqual(await (await request('/api/bank-sync/inbox/pairs', { headers: { cookie } })).json(), {
    pairs: [expected],
  });
});

test('the inbox is the caller’s own, in every route (S10)', async () => {
  const { request, cookie, sqlite, userId, signUp } = await twoBanks();
  const bob = await signUp('bob@example.com');
  seedSettings(sqlite, bob.userId);
  seedConsent(sqlite, bob.userId, { id: 'connection-bob', aspspName: 'Banco Santander' }, [
    { hash: 'hash-bob', uid: 'link-bob', productId: null },
  ]);
  seedSyncRow(sqlite, userId, { linkId: 'link-openbank', externalId: 'ref-ana' });
  seedSyncRow(sqlite, bob.userId, { linkId: 'link-bob', externalId: 'ref-bob' });

  const mine = await inbox(request, cookie);
  assert.deepEqual(
    mine.groups.flatMap((group) => group.rows.map((row) => row.title)),
    ['Compra'],
  );
  assert.equal(mine.pending, 1);

  const theirs = await inbox(request, bob.cookie);
  assert.deepEqual(
    theirs.groups.map((group) => [group.bank, group.productId, group.rows.map((row) => row.title)]),
    [['Banco Santander', null, ['Compra']]],
  );
  assert.equal(theirs.pending, 1);
  assert.deepEqual(await (await request('/api/bank-sync/inbox/pairs', { headers: { cookie: bob.cookie } })).json(), {
    pairs: [],
  });
  assert.deepEqual(await (await request('/api/bank-sync/inbox/count', { headers: { cookie: bob.cookie } })).json(), {
    pending: 1,
  });
});

test('without a session the inbox answers 401', async () => {
  const { request } = await twoBanks();
  const routes: [string, 'GET' | 'POST'][] = [
    ['/api/bank-sync/inbox', 'GET'],
    ['/api/bank-sync/inbox/count', 'GET'],
    ['/api/bank-sync/inbox/pairs', 'GET'],
    ['/api/bank-sync/inbox/accept', 'POST'],
    ['/api/bank-sync/inbox/dismiss', 'POST'],
    ['/api/bank-sync/inbox/accept-pair', 'POST'],
  ];
  for (const [path, method] of routes) {
    const res = await request(path, { method, body: method === 'POST' ? JSON.stringify({ rowIds: [] }) : undefined });
    assert.equal(res.status, 401, path);
  }
});
