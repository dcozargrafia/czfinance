import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { createTransaction } = await import('./create-transaction.ts');
const { updateTransaction } = await import('./update-transaction.ts');
const { listTransactions } = await import('./list-transactions.ts');
const { confirmRecurringExpense } = await import('../recurring-expenses/confirm-recurring-expense.ts');
const { createTransfer } = await import('../transfers/create-transfer.ts');

const occurredAt = '2026-10-02T15:00:00.000Z';

const setup = () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  return { sqlite, db: createDb(d1) };
};

const spend = (db: ReturnType<typeof createDb>, over: Record<string, unknown> = {}) =>
  createTransaction(db, USER_ID, {
    type: 'expense',
    amount: 100,
    source: { type: 'product', id: 'product-1' },
    categoryId: 'category-1',
    occurredAt,
    ...over,
  });

test('create defaults excluded to false and accepts true', async () => {
  const { db } = setup();

  const counted = await spend(db);
  const excluded = await spend(db, { excluded: true });

  assert.equal(counted.excluded, false);
  assert.equal(excluded.excluded, true);
});

test('update toggles the exclusion mark and an edit that omits it keeps it', async () => {
  const { db } = setup();
  const created = await spend(db);

  assert.equal((await updateTransaction(db, USER_ID, created.id, { excluded: true })).excluded, true);
  assert.equal((await updateTransaction(db, USER_ID, created.id, { title: 'Lunch' })).excluded, true);
  assert.equal((await updateTransaction(db, USER_ID, created.id, { excluded: false })).excluded, false);
});

test('a transfer fee cannot be marked excluded', async () => {
  const { db } = setup();
  await createTransfer(db, USER_ID, {
    from: { type: 'product', id: 'product-1' },
    to: { type: 'card', id: 'card-1' },
    amount: 100,
    fee: 5,
  });
  const fee = (await listTransactions(db, USER_ID, 'en', {})).find((row) => row.transferId);
  assert.ok(fee);

  await assert.rejects(() => updateTransaction(db, USER_ID, fee.id, { excluded: true }), {
    code: 'transaction_from_transfer',
    status: 409,
  });
});

test('confirming a recurring expense creates a counted movement', async () => {
  const { db, sqlite } = setup();
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('recurring-1', 'user-1', 'Rent', 10000, 'COP', 'product-1', 'category-1', 'monthly', '2026-10-02', '2026-11-02', 1, 1);
  `);

  const result = await confirmRecurringExpense(db, USER_ID, { id: 'recurring-1' });

  assert.equal(result.transaction.excluded, false);
});
