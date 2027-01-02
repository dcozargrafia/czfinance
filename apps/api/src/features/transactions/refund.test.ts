// The mark that makes an income a refund (#253): who can carry it, and what each edit does to it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getBalances } = await import('../balances/get-balances.ts');
const { createExpectedIncome } = await import('../expected-incomes/create-expected-income.ts');
const { convertToTransfer } = await import('../transfers/convert-to-transfer.ts');
const { undoTransferConversion } = await import('../transfers/undo-transfer-conversion.ts');
const { exportMovementsCsv } = await import('../user-data/export-movements-csv.ts');
const { createTransaction } = await import('./create-transaction.ts');
const { importTransactions } = await import('./import-transactions.ts');
const { listTransactions, listTransactionsInput } = await import('./list-transactions.ts');
const { searchTransactions, searchTransactionsInput } = await import('./search-transactions.ts');
const { setTransactionsCategory } = await import('./set-transactions-category.ts');
const { updateTransaction } = await import('./update-transaction.ts');

const ACCOUNT = { type: 'product' as const, id: 'product-1' };
const occurredAt = '2026-10-02T15:00:00.000Z';

function setup(t: TestContext) {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
      VALUES ('product-2', 'user-1', 'account-1', 'savings', 'Savings', 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at)
      VALUES ('clothes', 'user-1', 'Clothes', 'expense', 1), ('salary', 'user-1', 'Salary', 'income', 1);
  `);
  const db = createDb(d1);
  const add = (over: Partial<Parameters<typeof createTransaction>[2]> = {}) =>
    createTransaction(db, USER_ID, {
      type: 'income',
      amount: 30,
      source: ACCOUNT,
      categoryId: 'category-1',
      refund: true,
      title: 'Zara',
      occurredAt,
      ...over,
    });
  const stored = (id: string) => ({
    ...sqlite.prepare('SELECT type, refund, category_id FROM "transaction" WHERE id = ?').get(id),
  });
  const checked: string[][] = [];
  const effects = {
    notify: () => {},
    checkBudgets: async (ids: string[]) => void checked.push(ids),
  } as unknown as NonNullable<Parameters<typeof createTransaction>[4]>;
  return { sqlite, db, add, stored, effects, checked };
}

const refused = (code: string) => (error: { code?: string; message?: string }) =>
  error.code === code || error.message === code;

test('a refund is an income in an expense category, and nothing else can be one', async (t) => {
  const { add, stored } = setup(t);
  const view = await add();
  assert.equal(view.refund, true);
  assert.deepEqual(stored(view.id), { type: 'income', refund: 1, category_id: 'category-1' });

  await assert.rejects(add({ categoryId: 'salary' }), refused('category_kind_mismatch'));
  await assert.rejects(add({ type: 'expense' }), refused('invalid_input'));
  await assert.rejects(add({ source: { type: 'card', id: 'card-1' }, installmentMonths: 3 }), refused('invalid_input'));
  await assert.rejects(add({ refund: undefined }), refused('category_kind_mismatch'));
});

test('an income becomes a refund and back with the category of its new side', async (t) => {
  const { db, add, stored } = setup(t);
  const { id } = await add({ refund: false, categoryId: 'salary' });

  await assert.rejects(updateTransaction(db, USER_ID, id, { refund: true }), refused('category_kind_mismatch'));
  await updateTransaction(db, USER_ID, id, { refund: true, categoryId: 'clothes' });
  assert.deepEqual(stored(id), { type: 'income', refund: 1, category_id: 'clothes' });
  await updateTransaction(db, USER_ID, id, { title: 'Zara return' });
  assert.equal(stored(id).refund, 1, 'an edit that does not name it keeps it');
  await assert.rejects(updateTransaction(db, USER_ID, id, { refund: false }), refused('category_kind_mismatch'));
  await updateTransaction(db, USER_ID, id, { refund: false, categoryId: 'salary' });
  assert.deepEqual(stored(id), { type: 'income', refund: 0, category_id: 'salary' });
});

test('turning a refund into an expense takes the mark away', async (t) => {
  const { db, add, stored } = setup(t);
  const { id } = await add();
  await updateTransaction(db, USER_ID, id, { type: 'expense' });
  assert.deepEqual(stored(id), { type: 'expense', refund: 0, category_id: 'category-1' });
});

test('the budget a refund lowered is checked again when the refund leaves it', async (t) => {
  const { db, add, effects, checked } = setup(t);
  const { id } = await add();
  await updateTransaction(db, USER_ID, id, { categoryId: 'clothes' }, effects);
  await updateTransaction(db, USER_ID, id, { refund: false, categoryId: 'salary' }, effects);
  await updateTransaction(db, USER_ID, id, { title: 'Pay' }, effects);
  assert.deepEqual(checked, [['category-1'], ['clothes']]);
});

test('the expense filter brings refunds and the income filter leaves them out', async (t) => {
  const { db, add } = setup(t);
  const refund = await add();
  const expense = await add({ type: 'expense', refund: false });
  const income = await add({ refund: false, categoryId: 'salary' });
  const idsOf = async (type: 'income' | 'expense') =>
    (await listTransactions(db, USER_ID, 'en', listTransactionsInput.parse({ type }))).map((row) => row.id).sort();

  assert.deepEqual(await idsOf('expense'), [refund.id, expense.id].sort());
  assert.deepEqual(await idsOf('income'), [income.id]);
  const found = await searchTransactions(
    db,
    USER_ID,
    'en',
    searchTransactionsInput.parse({ q: 'zara', type: 'expense' }),
  );
  assert.equal(JSON.stringify(found.results).match(/refund/g)?.length, 1);
});

test('a category for many movements reaches the refunds with the expenses', async (t) => {
  const { db, add, stored } = setup(t);
  const refund = await add();
  const income = await add({ refund: false, categoryId: 'salary' });
  await setTransactionsCategory(db, USER_ID, { ids: [refund.id, income.id], expense: 'clothes' });
  assert.equal(stored(refund.id).category_id, 'clothes');
  assert.equal(stored(income.id).category_id, 'salary');
});

test('an import books the rows marked as refunds, and refuses the mark where it cannot be', async (t) => {
  const { sqlite, db } = setup(t);
  const row = { type: 'income' as const, amount: 30, occurredAt: '2026-10-02', title: 'ZARA', refund: true };
  const run = (rows: object[]) =>
    importTransactions(db, USER_ID, 'en', { source: ACCOUNT, rows, dryRun: false } as never);

  await run([
    { ...row, categoryId: 'clothes' },
    { ...row, title: 'H&M' },
  ]);
  const booked = sqlite
    .prepare(
      `SELECT t.title, t.type, t.refund, coalesce(c.system_key, c.name) AS category
       FROM "transaction" t JOIN category c ON c.id = t.category_id ORDER BY t.title`,
    )
    .all();
  assert.deepEqual(
    booked.map((line) => ({ ...line })),
    [
      { title: 'H&M', type: 'income', refund: 1, category: 'other_expense' },
      { title: 'ZARA', type: 'income', refund: 1, category: 'Clothes' },
    ],
  );
  await assert.rejects(run([{ ...row, type: 'expense' }]), refused('invalid_input'));
  await assert.rejects(run([{ ...row, bill: 'bill-1' }]), refused('invalid_input'));
  await assert.rejects(run([{ ...row, transfer: 'transfer-1' }]), refused('invalid_input'));
  await assert.rejects(run([{ ...row, categoryId: 'salary' }]), refused('category_kind_mismatch'));
});

test('a refund is never the arrival of an expected income', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-01T15:00:00Z') });
  const { sqlite, db, add } = setup(t);
  sqlite.exec(`INSERT INTO user_currency (user_id, code) VALUES ('user-1', 'COP')`);
  await createExpectedIncome(db, USER_ID, {
    name: 'Zara',
    amount: 30,
    frequency: 'monthly',
    nextOn: '2026-10-02',
  });
  const linked = () =>
    sqlite.prepare('SELECT count(*) AS n FROM "transaction" WHERE expected_income_id IS NOT NULL').get()!.n;

  await add();
  assert.equal(linked(), 0);
  await add({ refund: false, categoryId: 'salary' });
  assert.equal(linked(), 1, 'the same money as plain income is');
});

test('converting a refund into a transfer and undoing it brings the mark back', async (t) => {
  const { db, add, stored } = setup(t);
  const { id } = await add({ categoryId: 'clothes' });
  const before = await getBalances(db, USER_ID);
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: id,
    otherSide: { type: 'product', id: 'product-2' },
  });
  await undoTransferConversion(db, USER_ID, transferId);
  assert.deepEqual(stored(id), { type: 'income', refund: 1, category_id: 'clothes' });
  assert.deepEqual(await getBalances(db, USER_ID), before);
});

test('a refund whose category is gone comes back in "Other expenses"', async (t) => {
  const { sqlite, db, add } = setup(t);
  const { id } = await add({ categoryId: 'clothes' });
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: id,
    otherSide: { type: 'product', id: 'product-2' },
  });
  sqlite.exec(`DELETE FROM category WHERE id = 'clothes'`);
  await undoTransferConversion(db, USER_ID, transferId);
  const back = sqlite
    .prepare(
      `SELECT t.refund, c.system_key FROM "transaction" t JOIN category c ON c.id = t.category_id WHERE t.id = ?`,
    )
    .get(id);
  assert.deepEqual({ ...back }, { refund: 1, system_key: 'other_expense' });
});

test('the CSV export names a refund as one', async (t) => {
  const { db, add } = setup(t);
  await add();
  const [, line] = (await exportMovementsCsv(db, USER_ID, 'en')).split(/\r?\n/);
  assert.match(line!, /\brefund\b/);
});
