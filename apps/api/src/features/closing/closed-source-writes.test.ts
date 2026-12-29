import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beforeNextBatch, CARD, codeOf, openLedger, OTHER, PRODUCT, USER_ID, WALLET } from './closing.fixture.ts';

const { closeSource } = await import('./close-source.ts');
const { mcpTools } = await import('../mcp/mcp.routes.ts');
const { wrapMcpTools } = await import('../mcp/tool-handler.ts');
const { createTransaction } = await import('../transactions/create-transaction.ts');
const { updateTransaction } = await import('../transactions/update-transaction.ts');
const { createTransfer } = await import('../transfers/create-transfer.ts');

/**
 * A closed account with a past: 100 in and 100 out, a transfer in and back out, and a transfer
 * converted from a movement, everything back at zero. The other account and the wallet stay open.
 */
async function closedLedger() {
  const ledger = openLedger();
  const { db, movement, sqlite } = ledger;
  const income = movement('product_id', 'product-1', 'income', 10_000);
  const expense = movement('product_id', 'product-1', 'expense', 10_000);
  const elsewhere = movement('product_id', 'product-2', 'income', 5_000);
  const moneyIn = await createTransfer(db, USER_ID, { from: OTHER, to: PRODUCT, amount: 10 });
  await createTransfer(db, USER_ID, { from: PRODUCT, to: OTHER, amount: 10 });
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
      VALUES ('stopped', '${USER_ID}', 'Gym', 100, 'COP', 'product-1', 'category-1', 'monthly', '2026-01-01', '2026-02-01', 0, 1),
             ('open-bill', '${USER_ID}', 'Rent', 100, 'COP', 'product-2', 'category-1', 'monthly', '2026-01-01', '2026-02-01', 1, 1);
    INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_cash_wallet_id, frequency, starts_on, next_due_on, active, created_at)
      VALUES ('open-plan', '${USER_ID}', 'Save', 100, 'COP', 'product-2', 'wallet-1', 'monthly', '2026-01-01', '2026-02-01', 1, 1);
  `);
  await closeSource(db, USER_ID, PRODUCT);
  return { ...ledger, income, expense, elsewhere, transferId: moneyIn.id };
}

type Closed = Awaited<ReturnType<typeof closedLedger>>;
type Call = [tool: string, args: (ledger: Closed) => Record<string, unknown>];

const bill = { name: 'Netflix', amount: 10, categoryId: 'category-1', frequency: 'monthly' };
const plan = { name: 'Save', amountCents: 100, currency: 'COP', frequency: 'monthly' };

/** Every tool that could leave money, a plan or a card on the closed account. */
const REFUSED: Call[] = [
  ['create_transaction', () => ({ type: 'expense', amount: 5, source: PRODUCT, categoryId: 'category-1' })],
  ['create_transaction', () => ({ type: 'expense', amount: 5, source: CARD, categoryId: 'category-1' })],
  ['update_transaction', ({ expense }) => ({ id: expense, amount: 5 })],
  ['update_transaction', ({ expense }) => ({ id: expense, occurredAt: '2026-01-01T10:00:00Z' })],
  ['update_transaction', ({ expense }) => ({ id: expense, source: OTHER })],
  ['update_transaction', ({ elsewhere }) => ({ id: elsewhere, source: PRODUCT })],
  ['delete_transaction', ({ expense }) => ({ id: expense })],
  ['create_transfer', () => ({ from: PRODUCT, to: OTHER, amount: 5 })],
  ['create_transfer', () => ({ from: OTHER, to: PRODUCT, amount: 5 })],
  ['create_transfer', () => ({ from: OTHER, to: CARD, amount: 5 })],
  ['update_transfer', ({ transferId }) => ({ id: transferId, amount: 5 })],
  ['update_transfer', ({ transferId }) => ({ id: transferId, to: WALLET })],
  ['update_transfer', ({ transferId }) => ({ id: transferId, fee: 1 })],
  ['update_transfer', ({ transferId }) => ({ id: transferId, inTransit: true })],
  ['delete_transfer', ({ transferId }) => ({ id: transferId })],
  ['convert_to_transfer', ({ expense }) => ({ transactionId: expense, otherSide: OTHER })],
  ['convert_to_transfer', ({ elsewhere }) => ({ transactionId: elsewhere, otherSide: PRODUCT })],
  ['adjust_balance', () => ({ source: PRODUCT, observedBalance: 50 })],
  ['create_recurring', () => ({ ...bill, source: PRODUCT })],
  ['update_recurring', () => ({ id: 'open-bill', source: PRODUCT })],
  ['update_recurring', () => ({ id: 'stopped', amount: 5 })],
  ['confirm_recurring', () => ({ id: 'stopped' })],
  ['convert_recurring_expense', () => ({ id: 'open-bill', to: PRODUCT, history: 'keep' })],
  ['create_recurring_transfer', () => ({ ...plan, from: OTHER, to: PRODUCT })],
  ['update_recurring_transfer', () => ({ id: 'open-plan', to: PRODUCT })],
  ['create_card', () => ({ productId: 'product-1', kind: 'debit', name: 'New' })],
  [
    'create_product',
    () => ({
      bankAccountId: 'account-1',
      type: 'pocket',
      name: 'Trips',
      currency: 'COP',
      parentProductId: 'product-1',
    }),
  ],
  ['record_card_statement', () => ({ cardId: 'card-1', payment: 5, closedOn: '2026-01-10', dueOn: '2026-01-20' })],
  [
    'import_transactions',
    () => ({ source: PRODUCT, dryRun: false, rows: [{ type: 'expense', amount: 5, occurredAt: '2026-01-10' }] }),
  ],
  [
    'import_transactions',
    () => ({ source: PRODUCT, dryRun: true, rows: [{ type: 'expense', amount: 5, occurredAt: '2026-01-10' }] }),
  ],
];

/** Runs a tool the way the MCP server does, with its errors rendered. */
async function callTool({ db }: Closed, name: string, args: Record<string, unknown>) {
  const tool = wrapMcpTools(mcpTools).find((candidate) => candidate.name === name)!;
  const execute = tool.execute as unknown as (
    args: unknown,
    ctx: unknown,
  ) => Promise<{ isError?: boolean; structuredContent?: { code: string } } & Record<string, unknown>>;
  return execute(args, { context: { db, userId: USER_ID, locale: 'en' } });
}

/** Everything the ledger and its plans hold. */
const snapshot = ({ sqlite }: Closed) =>
  [
    'transaction',
    'transfer',
    'balance_adjustment',
    'recurring_expense',
    'recurring_transfer',
    'card',
    'product',
    'card_statement',
  ].map((table) => sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all());

for (const [index, [tool, args]] of REFUSED.entries()) {
  test(`${tool} is refused on a closed account and writes nothing (${index + 1})`, async () => {
    const ledger = await closedLedger();
    const before = snapshot(ledger);
    const result = await callTool(ledger, tool, args(ledger));
    assert.equal(result.structuredContent?.code, 'source_closed', JSON.stringify(result));
    assert.deepEqual(snapshot(ledger), before);
  });
}

test('undoing a conversion is refused while the account its movement was on is closed', async () => {
  const ledger = openLedger();
  const { db, movement, count } = ledger;
  const { convertToTransfer } = await import('../transfers/convert-to-transfer.ts');
  const { undoTransferConversion } = await import('../transfers/undo-transfer-conversion.ts');
  const { updateTransfer } = await import('../transfers/update-transfer.ts');
  const expense = movement('product_id', 'product-1', 'expense', 500);
  const { transferId } = await convertToTransfer(db, USER_ID, { transactionId: expense, otherSide: WALLET });
  // The transfer leaves the account, which only its kept movement still names.
  await updateTransfer(db, USER_ID, transferId, { from: OTHER });
  await closeSource(db, USER_ID, PRODUCT);

  assert.equal(await codeOf(undoTransferConversion(db, USER_ID, transferId)), 'source_closed');
  assert.deepEqual([count('transfer'), count('transaction')], [1, 0]);
});

test('what moves no money still changes: title, description, category, excluded and the note', async () => {
  const ledger = await closedLedger();
  const { sqlite, expense, transferId } = ledger;
  const edited = await callTool(ledger, 'update_transaction', {
    id: expense,
    title: 'Rent',
    description: 'March',
    excluded: true,
    installmentMonths: 3,
  });
  assert.equal(edited.isError, undefined, JSON.stringify(edited));
  assert.equal(edited.title, 'Rent');
  assert.equal(edited.excluded, true);
  await callTool(ledger, 'update_transfer', { id: transferId, note: 'Moved' });
  assert.equal(sqlite.prepare('SELECT note FROM transfer WHERE id = ?').get(transferId)!.note, 'Moved');
});

test('an account closed between the read and the write takes no movement', async () => {
  const { db, d1, sqlite, count } = openLedger();
  beforeNextBatch(d1, () => sqlite.exec(`UPDATE product SET closed_at = 5 WHERE id = 'product-1'`));
  const input = { type: 'expense', amount: 5, source: PRODUCT, categoryId: 'category-1' } as const;
  assert.equal(await codeOf(createTransaction(db, USER_ID, input)), 'source_closed');
  assert.equal(count('transaction'), 0);
});

test('an edit of the title never puts back an amount changed elsewhere since', async () => {
  const { db, sqlite, movement } = openLedger();
  const id = movement('product_id', 'product-1', 'expense', 500);
  const update = updateTransaction(db, USER_ID, id, { title: 'Rent' });
  sqlite.exec(`UPDATE "transaction" SET amount_cents = 900 WHERE id = '${id}'`);
  await update;
  const row = sqlite.prepare('SELECT title, amount_cents AS cents FROM "transaction" WHERE id = ?').get(id)!;
  assert.deepEqual({ ...row }, { title: 'Rent', cents: 900 });
});

test('agents see which sources are closed, and have no tool to close, reopen or delete one', async () => {
  const ledger = await closedLedger();
  type Row = { source: { id: string }; closedAt?: string };
  const list = (await callTool(ledger, 'list_accounts', {})) as unknown as Record<
    'accounts' | 'debitCards' | 'creditCards',
    Row[]
  >;
  const closed = [...list.accounts, ...list.debitCards, ...list.creditCards]
    .filter((row) => row.closedAt)
    .map((row) => row.source.id);
  assert.deepEqual(closed.sort(), ['card-1', 'debit-1', 'product-1']);
  const names = mcpTools.map((tool) => tool.name as string);
  assert.deepEqual(
    names.filter((name) => /close|reopen|delete_(product|card|cash|bank|account)/.test(name)),
    [],
  );
});
