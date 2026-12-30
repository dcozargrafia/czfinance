import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from './fake-d1.ts';
import { seedCardUser, USER_ID as USER_A } from './seed.ts';
import './ts-imports.ts';

const USER_B = 'user-2';

const { createDb } = await import('../db.ts');
const { listAccounts } = await import('../features/accounts/list-accounts.ts');
const { updateProduct } = await import('../features/accounts/update-product.ts');
const { updateCard } = await import('../features/accounts/update-card.ts');
const { listCategories } = await import('../features/categories/list-categories.ts');
const { updateCategory } = await import('../features/categories/update-category.ts');
const { deleteCategory } = await import('../features/categories/delete-category.ts');
const { listTransactions } = await import('../features/transactions/list-transactions.ts');
const { updateTransaction } = await import('../features/transactions/update-transaction.ts');
const { deleteTransaction } = await import('../features/transactions/delete-transaction.ts');
const { listTransfers } = await import('../features/transfers/list-transfers.ts');
const { markTransferReceived } = await import('../features/transfers/mark-transfer-received.ts');
const { deleteTransfer } = await import('../features/transfers/delete-transfer.ts');
const { confirmRecurringExpense, deleteRecurringExpense, skipRecurringExpense } =
  await import('../features/recurring-expenses/confirm-recurring-expense.ts');
const { listRecurringExpenses } = await import('../features/recurring-expenses/list-recurring-expenses.ts');
const { updateRecurringExpense } = await import('../features/recurring-expenses/update-recurring-expense.ts');
const { updateRecurringTransfer } = await import('../features/recurring-transfers/update-recurring-transfer.ts');
const { updateExpectedIncome } = await import('../features/expected-incomes/update-expected-income.ts');
const { updateTransfer } = await import('../features/transfers/update-transfer.ts');
const { listExpectedIncomes } = await import('../features/expected-incomes/list-expected-incomes.ts');
const { deleteExpectedIncome } = await import('../features/expected-incomes/delete-expected-income.ts');
const { arriveExpectedIncome, listArrivalCandidates, reopenExpectedIncome, skipExpectedIncome } =
  await import('../features/expected-incomes/answer-expected-income.ts');
const { listWebhooks, deleteWebhook } = await import('../features/webhooks/webhooks.ts');
const { listBudgets } = await import('../features/budgets/list-budgets.ts');
const { deleteBudget } = await import('../features/budgets/delete-budget.ts');
const { listDocuments } = await import('../features/documents/list-documents.ts');
const { deleteDocument } = await import('../features/documents/document-storage.ts');

function seedTwoUsers() {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    insert into user (id, name, email, email_verified, created_at, updated_at)
    values ('${USER_B}', 'Bob', 'bob@example.com', 1, 1, 1);
    insert into user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at)
    values ('${USER_B}', 'CO', 'en', 'America/Bogota', 'COP', 1);

    insert into cash_wallet (id, user_id, name, currency, created_at)
    values ('wallet-a', '${USER_A}', 'Wallet A', 'COP', 1);
    insert into "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at)
    values ('tx-a', '${USER_A}', 'expense', 5000, 'COP', 'product-1', 'category-1', 1700000000000);
    insert into "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at)
    values ('income-a', '${USER_A}', 'income', 200000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-02-01T15:00:00Z')});
    insert into transfer (id, user_id, from_product_id, to_cash_wallet_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, received_at)
    values ('tr-a', '${USER_A}', 'product-1', 'wallet-a', 1000, 'COP', 1000, 'COP', 1700000000000, null);
    insert into recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    values ('rec-a', '${USER_A}', 'Rent', 100000, 'COP', 'product-1', 'category-1', 'monthly', '2026-01-01', '2026-02-01', 1, 1);
    insert into recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_cash_wallet_id, frequency, starts_on, next_due_on, active, created_at)
    values ('rtr-a', '${USER_A}', 'Cash', 1000, 'COP', 'product-1', 'wallet-a', 'monthly', '2026-01-01', '2026-02-01', 1, 1);
    insert into expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at)
    values ('inc-a', '${USER_A}', 'Payroll', 200000, 'COP', 'monthly', '2026-02-01', 1, 1);
    insert into webhook (id, user_id, url, secret, active, created_at)
    values ('wh-a', '${USER_A}', 'https://example.com/hook', 'secret-a', 1, 1);
    insert into budget (id, user_id, category_id, amount_cents, currency, created_at)
    values ('bud-a', '${USER_A}', 'category-1', 30000, 'COP', 1);
    insert into document (id, user_id, product_id, name, content_type, size_bytes, r2_key, created_at)
    values ('doc-a', '${USER_A}', 'product-1', 'statement.pdf', 'application/pdf', 123, 'users/user-1/doc-a', 1);
  `);
  const deletedKeys: string[] = [];
  const bucket = {
    put: async () => {},
    get: async () => null,
    delete: async (key: string) => {
      deletedKeys.push(key);
    },
  };
  return { sqlite, db: createDb(d1), bucket, deletedKeys };
}

test('cross-tenant isolation: user B cannot list, mutate, or delete user A resources', async () => {
  const { sqlite, db, bucket, deletedKeys } = seedTwoUsers();

  // Reads return empty for User B.
  const accountsB = await listAccounts(db, USER_B);
  assert.deepEqual(accountsB, { banks: [], cashWallets: [] });
  assert.deepEqual(await listCategories(db, USER_B, 'en'), []);
  assert.deepEqual(await listTransactions(db, USER_B, 'en', {}), []);
  assert.deepEqual(await listTransfers(db, USER_B, {}), []);
  assert.deepEqual(await listRecurringExpenses(db, USER_B, 'en', {}), []);
  assert.deepEqual(await listExpectedIncomes(db, USER_B), []);
  assert.deepEqual(await listWebhooks(db, USER_B), []);
  assert.deepEqual(await listBudgets(db, USER_B), []);
  assert.deepEqual(await listDocuments(db, USER_B, {}), []);

  // Mutations and deletes by User B on User A's IDs fail with 404.
  await assert.rejects(updateProduct(db, USER_B, 'product-1', { name: 'Hacked' }), {
    code: 'product_not_found',
    status: 404,
  });
  await assert.rejects(updateCard(db, USER_B, 'card-1', { name: 'Hacked' }), {
    code: 'card_not_found',
    status: 404,
  });
  await assert.rejects(updateCategory(db, USER_B, 'category-1', { name: 'Hacked' }), {
    code: 'category_not_found',
    status: 404,
  });
  await assert.rejects(deleteCategory(db, USER_B, 'category-1'), {
    code: 'category_not_found',
    status: 404,
  });
  await assert.rejects(updateTransaction(db, USER_B, 'tx-a', { title: 'Hacked' }), {
    code: 'transaction_not_found',
    status: 404,
  });
  await assert.rejects(deleteTransaction(db, USER_B, 'tx-a'), {
    code: 'transaction_not_found',
    status: 404,
  });
  await assert.rejects(markTransferReceived(db, USER_B, { id: 'tr-a' }), {
    code: 'transfer_not_found',
    status: 404,
  });
  await assert.rejects(deleteTransfer(db, USER_B, 'tr-a'), {
    code: 'transfer_not_found',
    status: 404,
  });
  await assert.rejects(confirmRecurringExpense(db, USER_B, { id: 'rec-a' }), {
    code: 'recurring_not_found',
    status: 404,
  });
  await assert.rejects(skipRecurringExpense(db, USER_B, { id: 'rec-a' }), {
    code: 'recurring_not_found',
    status: 404,
  });
  await assert.rejects(deleteRecurringExpense(db, USER_B, 'rec-a'), {
    code: 'recurring_not_found',
    status: 404,
  });
  await assert.rejects(updateRecurringExpense(db, USER_B, 'rec-a', { name: 'Hacked' }), {
    code: 'recurring_not_found',
    status: 404,
  });
  await assert.rejects(updateRecurringTransfer(db, USER_B, 'rtr-a', { name: 'Hacked' }), {
    code: 'recurring_transfer_not_found',
    status: 404,
  });
  await assert.rejects(updateExpectedIncome(db, USER_B, 'inc-a', { name: 'Hacked' }), {
    code: 'expected_income_not_found',
    status: 404,
  });
  for (const answer of [
    arriveExpectedIncome(db, USER_B, 'inc-a', { transactionId: 'income-a' }),
    skipExpectedIncome(db, USER_B, 'inc-a', {}),
    reopenExpectedIncome(db, USER_B, 'inc-a', { dueOn: '2026-01-01' }),
    listArrivalCandidates(db, USER_B, 'inc-a', undefined),
  ])
    await assert.rejects(answer, { code: 'expected_income_not_found', status: 404 });
  await assert.rejects(updateTransfer(db, USER_B, 'tr-a', { note: 'Hacked' }), {
    code: 'transfer_not_found',
    status: 404,
  });
  // User B's own rows cannot be pointed at what User A owns.
  sqlite.exec(`
    insert into cash_wallet (id, user_id, name, currency, created_at)
    values ('wallet-b', '${USER_B}', 'Wallet B', 'COP', 1), ('wallet-b2', '${USER_B}', 'Box B', 'COP', 1);
    insert into category (id, user_id, name, kind, created_at) values ('category-b', '${USER_B}', 'Food', 'expense', 1);
    insert into recurring_expense (id, user_id, name, amount_cents, currency, cash_wallet_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    values ('rec-b', '${USER_B}', 'Gym', 1000, 'COP', 'wallet-b', 'category-b', 'monthly', '2026-01-01', '2026-02-01', 1, 1);
    insert into recurring_transfer (id, user_id, name, amount_cents, currency, from_cash_wallet_id, to_cash_wallet_id, frequency, starts_on, next_due_on, active, created_at)
    values ('rtr-b', '${USER_B}', 'Box', 1000, 'COP', 'wallet-b', 'wallet-b2', 'monthly', '2026-01-01', '2026-02-01', 1, 1);
  `);
  // Nor can what User B expects be answered with an income of User A.
  sqlite.exec(`
    insert into expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at)
    values ('inc-b', '${USER_B}', 'Payroll', 200000, 'COP', 'monthly', '2026-02-01', 1, 1);
  `);
  await assert.rejects(arriveExpectedIncome(db, USER_B, 'inc-b', { transactionId: 'income-a' }), {
    code: 'transaction_not_found',
    status: 404,
  });
  assert.deepEqual(await listArrivalCandidates(db, USER_B, 'inc-b', '2026-02-01'), []);
  await assert.rejects(updateRecurringExpense(db, USER_B, 'rec-b', { source: { type: 'product', id: 'product-1' } }), {
    code: 'source_not_found',
    status: 404,
  });
  await assert.rejects(updateRecurringExpense(db, USER_B, 'rec-b', { categoryId: 'category-1' }), {
    code: 'category_not_found',
    status: 404,
  });
  for (const patch of [
    { from: { type: 'product' as const, id: 'product-1' } },
    { to: { type: 'cash_wallet' as const, id: 'wallet-a' } },
  ])
    await assert.rejects(updateRecurringTransfer(db, USER_B, 'rtr-b', patch), {
      code: 'source_not_found',
      status: 404,
    });
  await assert.rejects(deleteExpectedIncome(db, USER_B, 'inc-a'), {
    code: 'expected_income_not_found',
    status: 404,
  });
  await assert.rejects(deleteWebhook(db, USER_B, 'wh-a'), {
    code: 'webhook_not_found',
    status: 404,
  });
  await assert.rejects(deleteBudget(db, USER_B, 'bud-a'), {
    code: 'budget_not_found',
    status: 404,
  });
  await assert.rejects(deleteDocument(bucket, db, USER_B, 'doc-a'), {
    code: 'document_not_found',
    status: 404,
  });
  assert.deepEqual(deletedKeys, []);

  // Every single User A record is still intact.
  const tables = [
    ['product', 'product-1'],
    ['card', 'card-1'],
    ['category', 'category-1'],
    ['"transaction"', 'tx-a'],
    ['transfer', 'tr-a'],
    ['recurring_expense', 'rec-a'],
    ['recurring_transfer', 'rtr-a'],
    ['expected_income', 'inc-a'],
    ['webhook', 'wh-a'],
    ['budget', 'bud-a'],
    ['document', 'doc-a'],
  ] as const;
  for (const [table, id] of tables) {
    const row = sqlite.prepare(`select id from ${table} where id = ? and user_id = ?`).get(id, USER_A);
    assert.ok(row, `${table} row ${id} for user A must remain untouched`);
  }
});
