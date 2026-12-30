import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { seedConsent, seedSyncRow } from '../../test/bank-sync-provider.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { deleteCategory } = await import('../categories/delete-category.ts');
const { mergeCategories } = await import('../categories/merge-categories.ts');
const { listExpectedIncomes } = await import('../expected-incomes/list-expected-incomes.ts');
const { deleteRecurringExpense } = await import('../recurring-expenses/confirm-recurring-expense.ts');
const { convertRecurringExpense } = await import('../recurring-transfers/convert-recurring-expense.ts');
const { deleteRecurringTransfer } = await import('../recurring-transfers/delete-recurring-transfer.ts');
const { convertToTransfer } = await import('./convert-to-transfer.ts');
const { undoTransferConversion } = await import('./undo-transfer-conversion.ts');

// #167: what a converted movement points at can change or go while it waits inside the transfer. The
// database cannot protect ids kept in JSON, so Undo has to bring the movement back all the same.

const OTHER_USER_ID = 'user-2';
const toSavings = { type: 'product', id: 'product-2' } as const;

/** Ana with a second account, two spare expense categories, an income one, and one plain expense. */
const setup = () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
      VALUES ('product-2', '${USER_ID}', 'account-1', 'savings', 'Savings', 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES
      ('category-2', '${USER_ID}', 'Dining', 'expense', 1),
      ('category-3', '${USER_ID}', 'Going out', 'expense', 1),
      ('category-pay', '${USER_ID}', 'Salary', 'income', 1);
  `);
  return { sqlite, db: createDb(d1) };
};

/** One movement written as it is stored, with the links a test needs. */
const seedMovement = (
  sqlite: DatabaseSync,
  id: string,
  over: { type?: string; product?: string; category?: string; title?: string; externalId?: string } = {},
  links: { recurringExpenseId?: string; recurringTransferId?: string } = {},
) =>
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title,
        external_id, recurring_expense_id, recurring_transfer_id, occurred_at, created_at)
       VALUES (?, ?, ?, 10000, 'COP', ?, ?, ?, ?, ?, ?, 1, 1)`,
    )
    .run(
      id,
      USER_ID,
      over.type ?? 'expense',
      over.product ?? 'product-1',
      over.category ?? 'category-1',
      over.title ?? null,
      over.externalId ?? null,
      links.recurringExpenseId ?? null,
      links.recurringTransferId ?? null,
    );

const seedBill = (sqlite: DatabaseSync) =>
  sqlite.exec(`INSERT INTO recurring_expense
    (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, created_at)
    VALUES ('bill-1', '${USER_ID}', 'Rent', 10000, 'COP', 'product-1', 'category-1', 'monthly', '2026-01-10', '2026-03-10', 1)`);

const movement = (sqlite: DatabaseSync, id: string) => ({
  ...sqlite
    .prepare('SELECT category_id, title, recurring_expense_id, recurring_transfer_id FROM "transaction" WHERE id = ?')
    .get(id),
});

const count = (sqlite: DatabaseSync, table: string) =>
  Number(sqlite.prepare(`SELECT count(*) AS n FROM "${table}"`).get()!.n);

const syncRow = (sqlite: DatabaseSync, id: string) => ({
  ...sqlite.prepare('SELECT status, transaction_id FROM bank_sync_row WHERE id = ?').get(id),
});

test('after merging its category twice in a row, the movement returns in the last one', async () => {
  const { sqlite, db } = setup();
  // The title holds the very text the merge looks for, and must come back untouched.
  const title = '"categoryId":"category-1"';
  seedMovement(sqlite, 'tx-1', { title });
  const { transferId } = await convertToTransfer(db, USER_ID, { transactionId: 'tx-1', otherSide: toSavings });

  await mergeCategories(db, USER_ID, { sourceId: 'category-1', targetId: 'category-2' });
  await mergeCategories(db, USER_ID, { sourceId: 'category-2', targetId: 'category-3' });
  await undoTransferConversion(db, USER_ID, transferId);

  assert.deepEqual(movement(sqlite, 'tx-1'), {
    category_id: 'category-3',
    title,
    recurring_expense_id: null,
    recurring_transfer_id: null,
  });
  assert.equal(count(sqlite, 'transfer'), 0);
});

const systemKeyOf = (sqlite: DatabaseSync, id: string) =>
  sqlite
    .prepare('SELECT system_key FROM category WHERE id = (SELECT category_id FROM "transaction" WHERE id = ?)')
    .get(id)!.system_key;

test('after deleting its category, the movement returns in Other expenses and the answer says so', async () => {
  const { sqlite, db } = setup();
  seedMovement(sqlite, 'tx-1');
  const { transferId } = await convertToTransfer(db, USER_ID, { transactionId: 'tx-1', otherSide: toSavings });
  await deleteCategory(db, USER_ID, 'category-1');

  const result = await undoTransferConversion(db, USER_ID, transferId);

  assert.deepEqual(result, { id: transferId, restored: 1, alreadyRecorded: 0, fallbackCategories: ['other_expense'] });
  assert.equal(systemKeyOf(sqlite, 'tx-1'), 'other_expense');
  assert.equal(count(sqlite, 'transfer'), 0);
});

test('only the movement whose category was deleted changes category', async () => {
  const { sqlite, db } = setup();
  seedMovement(sqlite, 'out');
  seedMovement(sqlite, 'in', { type: 'income', product: 'product-2', category: 'category-pay' });
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: 'out',
    counterpartTransactionId: 'in',
  });
  await deleteCategory(db, USER_ID, 'category-pay');

  const result = await undoTransferConversion(db, USER_ID, transferId);

  assert.deepEqual(result.fallbackCategories, ['other_income']);
  assert.equal(movement(sqlite, 'out').category_id, 'category-1');
  assert.equal(systemKeyOf(sqlite, 'in'), 'other_income');
});

test('a merge moves only its own category in a conversion of two movements', async () => {
  const { sqlite, db } = setup();
  seedMovement(sqlite, 'out');
  seedMovement(sqlite, 'in', { type: 'income', product: 'product-2', category: 'category-pay' });
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: 'out',
    counterpartTransactionId: 'in',
  });

  await mergeCategories(db, USER_ID, { sourceId: 'category-1', targetId: 'category-2' });
  await undoTransferConversion(db, USER_ID, transferId);

  assert.equal(movement(sqlite, 'out').category_id, 'category-2');
  assert.equal(movement(sqlite, 'in').category_id, 'category-pay');
});

test("a merge never rewrites another user's conversion", async () => {
  const { sqlite, db } = setup();
  seedMovement(sqlite, 'tx-1');
  const { transferId } = await convertToTransfer(db, USER_ID, { transactionId: 'tx-1', otherSide: toSavings });
  sqlite.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      VALUES ('${OTHER_USER_ID}', 'Ben', 'ben@example.com', 1, 1, 1);
    UPDATE transfer SET user_id = '${OTHER_USER_ID}' WHERE id = '${transferId}';
  `);
  const stored = () => sqlite.prepare('SELECT converted_from FROM transfer').get()!.converted_from;
  const before = stored();

  await mergeCategories(db, USER_ID, { sourceId: 'category-1', targetId: 'category-2' });

  assert.equal(stored(), before);
});

test('after deleting its recurring expense, every converted movement returns without it', async () => {
  const { sqlite, db } = setup();
  seedBill(sqlite);
  seedMovement(sqlite, 'tx-1', {}, { recurringExpenseId: 'bill-1' });
  seedMovement(sqlite, 'tx-2', {}, { recurringExpenseId: 'bill-1' });
  await convertRecurringExpense(db, USER_ID, { id: 'bill-1', to: toSavings, history: 'convert' });
  await deleteRecurringExpense(db, USER_ID, 'bill-1');

  for (const { id } of sqlite.prepare('SELECT id FROM transfer').all()) {
    await undoTransferConversion(db, USER_ID, String(id));
  }

  assert.equal(movement(sqlite, 'tx-1').recurring_expense_id, null);
  assert.equal(movement(sqlite, 'tx-2').recurring_expense_id, null);
  assert.equal(count(sqlite, 'transfer'), 0);
});

test('a movement keeps the recurring transfer it confirmed, unless that one is gone', async () => {
  const { sqlite, db } = setup();
  for (const id of ['kept', 'gone']) {
    sqlite.exec(`INSERT INTO recurring_transfer
      (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, created_at)
      VALUES ('${id}', '${USER_ID}', 'Save', 10000, 'COP', 'product-1', 'product-2', 'monthly', '2026-01-10', '2026-03-10', 1)`);
    seedMovement(sqlite, `tx-${id}`, {}, { recurringTransferId: id });
  }
  const kept = await convertToTransfer(db, USER_ID, { transactionId: 'tx-kept', otherSide: toSavings });
  const gone = await convertToTransfer(db, USER_ID, { transactionId: 'tx-gone', otherSide: toSavings });
  await deleteRecurringTransfer(db, USER_ID, 'gone');

  await undoTransferConversion(db, USER_ID, kept.transferId);
  await undoTransferConversion(db, USER_ID, gone.transferId);

  assert.equal(movement(sqlite, 'tx-kept').recurring_transfer_id, 'kept');
  assert.equal(movement(sqlite, 'tx-gone').recurring_transfer_id, null);
});

test('a bank movement returns linked to its inbox row, and no other row is touched', async () => {
  const { sqlite, db } = setup();
  seedConsent(sqlite, USER_ID, { id: 'connection-1', aspspName: 'Openbank' }, [
    { hash: 'hash-1', uid: 'link-1', currency: 'COP', productId: 'product-1' },
  ]);
  seedMovement(sqlite, 'tx-1', { externalId: 'bank-1' });
  const { id: linkId } = sqlite.prepare('SELECT id FROM bank_account_link').get() as { id: string };
  seedSyncRow(sqlite, USER_ID, {
    id: 'row-1',
    linkId,
    externalId: 'bank-1',
    status: 'accepted',
    transactionId: 'tx-1',
  });
  seedSyncRow(sqlite, USER_ID, { id: 'row-2', linkId, externalId: 'bank-2', status: 'accepted' });
  const { transferId } = await convertToTransfer(db, USER_ID, { transactionId: 'tx-1', otherSide: toSavings });
  assert.deepEqual(syncRow(sqlite, 'row-1'), { status: 'accepted', transaction_id: null });

  await undoTransferConversion(db, USER_ID, transferId);

  assert.deepEqual(syncRow(sqlite, 'row-1'), { status: 'accepted', transaction_id: 'tx-1' });
  assert.deepEqual(syncRow(sqlite, 'row-2'), { status: 'accepted', transaction_id: null });
});

test('an expected income waits again while its movement is a transfer, and is answered when it returns (#247)', async () => {
  const { sqlite, db } = setup();
  sqlite.exec(`INSERT INTO expected_income
    (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at)
    VALUES ('salary', '${USER_ID}', 'Salary', 10000, 'COP', 'monthly', '2026-01-10', 1, 1)`);
  seedMovement(sqlite, 'pay', { type: 'income', category: 'category-pay' });
  sqlite.exec(`UPDATE "transaction" SET expected_income_id = 'salary', paid_due_on = '2026-01-10' WHERE id = 'pay'`);
  const nextOn = async () => (await listExpectedIncomes(db, USER_ID))[0]!.nextOn;
  assert.equal(await nextOn(), '2026-02-10');

  const { transferId } = await convertToTransfer(db, USER_ID, { transactionId: 'pay', otherSide: toSavings });
  assert.equal(await nextOn(), '2026-01-10');
  await undoTransferConversion(db, USER_ID, transferId);
  assert.equal(await nextOn(), '2026-02-10');
});
