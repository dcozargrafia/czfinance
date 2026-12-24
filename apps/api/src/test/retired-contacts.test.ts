import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DatabaseSync } from 'node:sqlite';
import { createTestApp } from './app.ts';
import { seedCardUser, USER_ID } from './seed.ts';
import { openTestDb } from './fake-d1.ts';

const { createDb } = await import('../db.ts');
const { mcpTools } = await import('../features/mcp/mcp.routes.ts');
const { createTransaction } = await import('../features/transactions/create-transaction.ts');
const { updateTransaction } = await import('../features/transactions/update-transaction.ts');
const { listTransactions } = await import('../features/transactions/list-transactions.ts');
const { importTransactions } = await import('../features/transactions/import-transactions.ts');
const { createRecurringExpense } = await import('../features/recurring-expenses/create-recurring-expense.ts');
const { createExpectedIncome } = await import('../features/expected-incomes/create-expected-income.ts');
const { convertToTransfer } = await import('../features/transfers/convert-to-transfer.ts');
const { undoTransferConversion } = await import('../features/transfers/undo-transfer-conversion.ts');

// Contacts are gone (#130) but their table and columns stay for one release, so the previous Worker
// can come back. These tests hold what that means for old clients and for rows written before.

const seed = () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO user_currency (user_id, code, created_at) VALUES ('${USER_ID}', 'COP', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet-1', '${USER_ID}', 'Wallet', 'COP', 1);
    INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES ('contact-1', '${USER_ID}', 'Shop', 'business', 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, counterparty_id, title, occurred_at)
    VALUES ('old', '${USER_ID}', 'expense', 5000, 'COP', 'product-1', 'category-1', 'contact-1', 'Bread', 1700000000000);
  `);
  return { sqlite, db: createDb(d1) };
};

const contactOf = (sqlite: DatabaseSync, table: string, id: string) =>
  (sqlite.prepare(`SELECT counterparty_id AS contact FROM "${table}" WHERE id = ?`).get(id) as { contact: unknown })
    .contact;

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
  const { sqlite, db } = seed();
  const base = { amount: 10, source: product, categoryId: 'category-1' };

  const created = await createTransaction(db, USER_ID, { ...base, type: 'expense', ...stale });
  assert.equal(contactOf(sqlite, 'transaction', created.id), null);
  assert.ok(!('counterpartyId' in created));

  const recurring = await createRecurringExpense(db, USER_ID, {
    ...base,
    name: 'Rent',
    frequency: 'monthly',
    ...stale,
  });
  assert.equal(contactOf(sqlite, 'recurring_expense', recurring.id), null);

  const income = await createExpectedIncome(db, USER_ID, {
    name: 'Salary',
    amount: 100,
    frequency: 'monthly',
    ...stale,
  });
  assert.equal(contactOf(sqlite, 'expected_income', income.id), null);

  const row = { type: 'expense' as const, amount: 3, occurredAt: '2026-10-01', title: 'Imported', ...stale };
  const imported = await importTransactions(db, USER_ID, 'en', { source: product, rows: [row], dryRun: false });
  assert.equal(imported.created, 1);
  const { contact } = sqlite
    .prepare(`SELECT counterparty_id AS contact FROM "transaction" WHERE title = 'Imported'`)
    .get() as { contact: unknown };
  assert.equal(contact, null);
});

test('a movement that had a contact lists without it, and an edit works', async () => {
  const { db } = seed();
  await updateTransaction(db, USER_ID, 'old', { title: 'Baguette' });
  const filters: object = stale;
  const [movement] = await listTransactions(db, USER_ID, 'en', filters);
  assert.equal(movement?.title, 'Baguette');
  assert.ok(movement && !('counterparty' in movement));
});

test('undoing a conversion saved before the change brings the movement back, even if its contact is gone', async () => {
  const { sqlite, db } = seed();
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: 'old',
    otherSide: { type: 'cash_wallet', id: 'wallet-1' },
  });
  const saved = () =>
    JSON.parse(
      (sqlite.prepare('SELECT converted_from AS s FROM transfer WHERE id = ?').get(transferId) as { s: string }).s,
    ) as { movements: Record<string, unknown>[] };

  // The previous Worker requires the key, so a rollback can still undo what this one converts.
  assert.equal(saved().movements[0]!.counterpartyId, null);

  const old = saved();
  old.movements[0]!.counterpartyId = 'a-contact-deleted-since';
  sqlite.prepare('UPDATE transfer SET converted_from = ? WHERE id = ?').run(JSON.stringify(old), transferId);

  assert.equal((await undoTransferConversion(db, USER_ID, transferId)).restored, 1);
  assert.equal(contactOf(sqlite, 'transaction', 'old'), null);
  assert.equal((await listTransactions(db, USER_ID, 'en', {}))[0]?.title, 'Bread');
});
