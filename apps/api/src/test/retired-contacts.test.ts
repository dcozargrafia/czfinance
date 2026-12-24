import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from './app.ts';
import { seedCardUser, USER_ID } from './seed.ts';
import { openTestDb } from './fake-d1.ts';

const { createDb } = await import('../db.ts');
const { mcpTools } = await import('../features/mcp/mcp.routes.ts');
const { createTransaction } = await import('../features/transactions/create-transaction.ts');
const { listTransactions } = await import('../features/transactions/list-transactions.ts');
const { importTransactions } = await import('../features/transactions/import-transactions.ts');
const { createRecurringExpense } = await import('../features/recurring-expenses/create-recurring-expense.ts');
const { createExpectedIncome } = await import('../features/expected-incomes/create-expected-income.ts');
const { convertToTransfer } = await import('../features/transfers/convert-to-transfer.ts');
const { undoTransferConversion } = await import('../features/transfers/undo-transfer-conversion.ts');

// Contacts are gone (#130, #140). These tests hold what that means for clients that still send one and
// for conversions saved while movements had one.

const seed = () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO user_currency (user_id, code, created_at) VALUES ('${USER_ID}', 'COP', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet-1', '${USER_ID}', 'Wallet', 'COP', 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at)
    VALUES ('old', '${USER_ID}', 'expense', 5000, 'COP', 'product-1', 'category-1', 'Bread', 1700000000000);
  `);
  return { sqlite, db: createDb(d1) };
};

const product = { type: 'product' as const, id: 'product-1' };
/** What a client that still knows contacts sends. MCP hands unknown arguments to the use case as they came. */
const stale = { counterpartyId: 'contact-1' };

test('no MCP tool manages, takes or mentions a contact', () => {
  assert.ok(mcpTools.length > 50);
  for (const tool of mcpTools) {
    const shape = Object.keys((tool.inputSchema as unknown as { shape?: object }).shape ?? {});
    assert.doesNotMatch(tool.name, /contact|counterpart/, tool.name);
    assert.doesNotMatch(tool.description, /contact/i, tool.name);
    assert.ok(!shape.includes('counterpartyId'), tool.name);
  }
});

test('the contacts API is gone', async () => {
  const { request, signUp } = createTestApp();
  const { cookie } = await signUp();
  assert.equal((await request('/api/counterparties', { headers: { cookie } })).status, 404);
});

test('a contact sent by an old client is ignored and the row is still recorded', async () => {
  const { db } = seed();
  const base = { amount: 10, source: product, categoryId: 'category-1' };

  const created = await createTransaction(db, USER_ID, { ...base, type: 'expense', ...stale });
  assert.ok(!('counterpartyId' in created));
  assert.ok((await createRecurringExpense(db, USER_ID, { ...base, name: 'Rent', frequency: 'monthly', ...stale })).id);
  assert.ok(
    (await createExpectedIncome(db, USER_ID, { name: 'Salary', amount: 100, frequency: 'monthly', ...stale })).id,
  );

  const row = { type: 'expense' as const, amount: 3, occurredAt: '2026-10-01', title: 'Imported', ...stale };
  const imported = await importTransactions(db, USER_ID, 'en', { source: product, rows: [row], dryRun: false });
  assert.equal(imported.created, 1);

  const filters: object = stale;
  assert.equal((await listTransactions(db, USER_ID, 'en', filters)).length, 3, 'a contact filter shows every movement');
});

test('undoing a conversion saved while its movement had a contact brings the movement back', async () => {
  const { sqlite, db } = seed();
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: 'old',
    otherSide: { type: 'cash_wallet', id: 'wallet-1' },
  });
  const { snapshot } = sqlite
    .prepare('SELECT converted_from AS snapshot FROM transfer WHERE id = ?')
    .get(transferId) as {
    snapshot: string;
  };
  const saved = JSON.parse(snapshot) as { movements: Record<string, unknown>[] };
  assert.ok(!('counterpartyId' in saved.movements[0]!), 'a new conversion saves no contact');

  saved.movements[0]!.counterpartyId = 'contact-1';
  sqlite.prepare('UPDATE transfer SET converted_from = ? WHERE id = ?').run(JSON.stringify(saved), transferId);

  assert.equal((await undoTransferConversion(db, USER_ID, transferId)).restored, 1);
  const [movement] = await listTransactions(db, USER_ID, 'en', {});
  assert.equal(movement?.id, 'old');
  assert.equal(movement?.title, 'Bread');
});
