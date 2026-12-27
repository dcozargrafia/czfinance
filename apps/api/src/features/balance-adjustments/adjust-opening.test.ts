import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { adjustBalance } = await import('./adjust-balance.ts');
const { getBalanceHistory } = await import('../balances/get-balance-history.ts');

const { importTransactions } = await import('../transactions/import-transactions.ts');
const { getBalances } = await import('../balances/get-balances.ts');

const source = { type: 'product', id: 'product-1' } as const;

test('only the first balance given to an account is marked as its opening', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-15T12:00:00Z') });
  t.after(() => mock.timers.reset());
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const db = createDb(d1);

  await adjustBalance(db, USER_ID, { source, observedBalance: 1000 });
  mock.timers.tick(1000);
  await adjustBalance(db, USER_ID, { source, observedBalance: 900 });
  mock.timers.tick(1000);
  // The history already shows 1,000 in October, so the difference is taken from there and not from 0.
  const backdated = await adjustBalance(db, USER_ID, {
    source,
    observedBalance: 1200,
    adjustedAt: '2026-10-31T12:00:00Z',
  });

  assert.deepEqual(backdated, { delta: 200, balance: 900 });
  const rows = sqlite
    .prepare(
      'SELECT observed_balance_cents AS observed, is_opening AS opening FROM balance_adjustment ORDER BY created_at',
    )
    .all();
  assert.deepEqual(
    rows.map((row) => ({ ...row })),
    [
      { observed: 1000_00, opening: 1 },
      { observed: 900_00, opening: 0 },
      { observed: 1200_00, opening: 1 },
    ],
  );
});

test('an account that held 0 before its opening can say so', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-15T12:00:00Z') });
  t.after(() => mock.timers.reset());
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const db = createDb(d1);
  await adjustBalance(db, USER_ID, { source, observedBalance: 1000 });
  mock.timers.tick(1000);

  const zero = await adjustBalance(db, USER_ID, {
    source,
    observedBalance: 0,
    adjustedAt: '2026-10-31T12:00:00Z',
  });

  assert.deepEqual(zero, { delta: -1000, balance: 1000 });
  const history = await getBalanceHistory(db, USER_ID, { months: 3, sourceType: 'product', sourceId: 'product-1' });
  assert.deepEqual(
    history.map((point) => point.source!.amountCents),
    [0, 0, 1000_00],
  );
});

const importRows = (
  db: ReturnType<typeof createDb>,
  rows: [type: 'income' | 'expense', amount: number, day: string][],
) =>
  importTransactions(db, USER_ID, 'en', {
    source,
    dryRun: false,
    rows: rows.map(([type, amount, occurredAt]) => ({ type, amount, occurredAt })),
  });
const heldNow = async (db: ReturnType<typeof createDb>) =>
  (await getBalances(db, USER_ID)).accounts.find((account) => account.ref.id === source.id)!.balanceCents;
const heldByMonth = async (db: ReturnType<typeof createDb>) =>
  (await getBalanceHistory(db, USER_ID, { months: 4, sourceType: 'product', sourceId: source.id })).map(
    (point) => point.source!.amountCents,
  );
/** The account was added on December 15 at 09:00 in Bogotá. */
const openedBlank = () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.prepare('UPDATE product SET created_at = ?').run(Date.parse('2026-12-15T14:00:00Z'));
  return createDb(d1);
};

test('an account opened blank, synced and then adjusted works its past back', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-15T15:00:00Z') });
  t.after(() => mock.timers.reset());
  const db = openedBlank();
  await importRows(db, [
    ['expense', 200, '2026-10-10'],
    ['expense', 117, '2026-11-10'],
  ]);

  await adjustBalance(db, USER_ID, { source, observedBalance: 1000, expectedBalance: -317 });

  assert.deepEqual(await heldByMonth(db), [1317_00, 1117_00, 1000_00, 1000_00]);
  assert.equal(await heldNow(db), 1000_00);

  mock.timers.tick(60_000);
  await adjustBalance(db, USER_ID, { source, observedBalance: 900 });
  assert.deepEqual(await heldByMonth(db), [1317_00, 1117_00, 1000_00, 900_00]);
});

test('an account that started at 0 in the app and is corrected later keeps its past', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-15T15:00:00Z') });
  t.after(() => mock.timers.reset());
  const db = openedBlank();
  // Dated by day, so stored at an hour before the one the account was added at.
  await importRows(db, [['income', 100, '2026-12-15']]);
  mock.timers.setTime(Date.parse('2027-02-10T15:00:00Z'));

  await adjustBalance(db, USER_ID, { source, observedBalance: 120, expectedBalance: 100 });

  assert.deepEqual(await heldByMonth(db), [0, 100_00, 100_00, 120_00]);
  assert.equal(await heldNow(db), 120_00);
});
