import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';
import type { PushKind } from './push-copy.ts';
import type { PushEffects } from './send-push.ts';

const { createDb } = await import('../../db.ts');
const { createTransaction } = await import('../transactions/create-transaction.ts');
const { importTransactions } = await import('../transactions/import-transactions.ts');
const { createTransfer } = await import('../transfers/create-transfer.ts');
const { markTransferReceived } = await import('../transfers/mark-transfer-received.ts');
const { adjustBalance } = await import('../balance-adjustments/adjust-balance.ts');
const { confirmRecurringExpense } = await import('../recurring-expenses/confirm-recurring-expense.ts');

function spyEffects() {
  const notified: PushKind[] = [];
  const effects: PushEffects = {
    notify: (kind) => {
      notified.push(kind);
    },
    checkBudgets: () => {},
  };
  return { notified, effects };
}

test('createTransaction notifies with the created movement type (income or expense)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(
    `insert into category (id, user_id, name, kind, created_at) values ('cat-inc', 'user-1', 'Salary', 'income', 1)`,
  );
  const db = createDb(d1);
  const { notified, effects } = spyEffects();

  await createTransaction(
    db,
    USER_ID,
    { type: 'expense', amount: 15, source: { type: 'product', id: 'product-1' }, categoryId: 'category-1' },
    {},
    effects,
  );
  await createTransaction(
    db,
    USER_ID,
    { type: 'income', amount: 100, source: { type: 'product', id: 'product-1' }, categoryId: 'cat-inc' },
    {},
    effects,
  );

  assert.deepEqual(notified, ['expense', 'income']);
});

test('importTransactions notifies only on a real import that creates at least one row', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const db = createDb(d1);
  const { notified, effects } = spyEffects();
  const row = {
    type: 'expense' as const,
    amount: 25,
    occurredAt: '2026-03-10',
    title: 'Coffee',
    categoryId: 'category-1',
  };

  // Dry run writes nothing -> no push.
  const preview = await importTransactions(
    db,
    USER_ID,
    'en',
    { source: { type: 'product', id: 'product-1' }, rows: [row], dryRun: true },
    effects,
  );
  assert.equal(preview.created, 0);
  assert.deepEqual(notified, []);

  // Real import creates 1 row -> pushes 'import'.
  const real = await importTransactions(
    db,
    USER_ID,
    'en',
    { source: { type: 'product', id: 'product-1' }, rows: [row], dryRun: false },
    effects,
  );
  assert.equal(real.created, 1);
  assert.deepEqual(notified, ['import']);

  // Re-importing the exact duplicate creates 0 rows -> no push.
  const repeat = await importTransactions(
    db,
    USER_ID,
    'en',
    { source: { type: 'product', id: 'product-1' }, rows: [row], dryRun: false },
    effects,
  );
  assert.equal(repeat.created, 0);
  assert.deepEqual(notified, ['import']);
});

test('createTransfer and markTransferReceived notify transfer and transfer_received', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(
    `insert into cash_wallet (id, user_id, name, currency, created_at) values ('wallet-1', 'user-1', 'Cash', 'COP', 1)`,
  );
  const db = createDb(d1);
  const { notified, effects } = spyEffects();

  const created = await createTransfer(
    db,
    USER_ID,
    {
      from: { type: 'product', id: 'product-1' },
      to: { type: 'cash_wallet', id: 'wallet-1' },
      amount: 50,
      inTransit: true,
      sentAt: '2026-03-10T10:00:00Z',
    },
    effects,
  );
  await markTransferReceived(db, USER_ID, { id: created.id, receivedAt: '2026-03-10T12:00:00Z' }, effects);

  assert.deepEqual(notified, ['transfer', 'transfer_received']);
});

test('adjustBalance notifies only when delta is non-zero', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const db = createDb(d1);
  const { notified, effects } = spyEffects();

  // Initial balance is 0 -> observed 0 has delta 0 -> no push.
  const noop = await adjustBalance(
    db,
    USER_ID,
    { source: { type: 'product', id: 'product-1' }, observedBalance: 0 },
    effects,
  );
  assert.equal(noop.delta, 0);
  assert.deepEqual(notified, []);

  // Non-zero delta -> pushes 'balance_adjustment'.
  const real = await adjustBalance(
    db,
    USER_ID,
    { source: { type: 'product', id: 'product-1' }, observedBalance: 42 },
    effects,
  );
  assert.equal(real.delta, 42);
  assert.deepEqual(notified, ['balance_adjustment']);
});

test('confirmRecurringExpense notifies expense', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    insert into recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    values ('rec-1', 'user-1', 'Gym', 3000, 'COP', 'product-1', 'category-1', 'monthly', '2026-03-01', '2026-03-01', 1, 1)
  `);
  const db = createDb(d1);
  const { notified, effects } = spyEffects();

  await confirmRecurringExpense(db, USER_ID, { id: 'rec-1' }, effects);
  assert.deepEqual(notified, ['expense']);
});
