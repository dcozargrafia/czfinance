import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { convertRecurringExpense } = await import('./convert-recurring-expense.ts');
const { convertToTransfer } = await import('../transfers/convert-to-transfer.ts');

const OTHER_USER_ID = 'user-2';

type Sqlite = ReturnType<typeof openTestDb>['sqlite'];

/**
 * User A: the checking product its card hangs off, a savings product, a foreign-currency product, a
 * cash wallet, and four recurring expenses — one off a product, one off the card, one already
 * inactive, and one of another user's.
 */
const seed = (sqlite: Sqlite) => {
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES
      ('savings-1', '${USER_ID}', 'account-1', 'savings', 'Savings', 'COP', 1),
      ('savings-usd', '${USER_ID}', 'account-1', 'savings', 'Savings USD', 'USD', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at)
    VALUES ('wallet-1', '${USER_ID}', 'Cash', 'COP', 1);

    INSERT INTO recurring_expense
      (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES
      ('rec-1', '${USER_ID}', 'Rent', 200000, 'COP', 'product-1', 'category-1', 'monthly', '2026-01-10', '2026-03-10', 1, 1),
      ('rec-off', '${USER_ID}', 'Old', 50000, 'COP', 'product-1', 'category-1', 'monthly', '2026-01-20', '2026-03-20', 0, 1);
    INSERT INTO recurring_expense
      (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES
      ('rec-card', '${USER_ID}', 'Gym', 80000, 'COP', 'card-1', 'category-1', 'monthly', '2026-01-15', '2026-03-15', 1, 1);

    INSERT INTO "transaction"
      (id, user_id, type, amount_cents, currency, product_id, category_id, recurring_expense_id, occurred_at)
    VALUES
      ('tx-1', '${USER_ID}', 'expense', 200000, 'COP', 'product-1', 'category-1', 'rec-1', 1767225600000),
      ('tx-2', '${USER_ID}', 'expense', 200000, 'COP', 'product-1', 'category-1', 'rec-1', 1769817600000),
      ('tx-free', '${USER_ID}', 'expense', 30000, 'COP', 'product-1', 'category-1', NULL, 1770000000000),
      ('tx-off', '${USER_ID}', 'expense', 50000, 'COP', 'product-1', 'category-1', 'rec-off', 1767225600000);
    INSERT INTO "transaction"
      (id, user_id, type, amount_cents, currency, card_id, category_id, recurring_expense_id, occurred_at)
    VALUES ('tx-card', '${USER_ID}', 'expense', 80000, 'COP', 'card-1', 'category-1', 'rec-card', 1767225600000);

    INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
    VALUES ('${OTHER_USER_ID}', 'Beto', 'beto@example.com', 1, 1, 1);
    INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at)
    VALUES ('${OTHER_USER_ID}', 'CO', 'en', 'America/Bogota', 'COP', 1);
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-2', '${OTHER_USER_ID}', 'Theirs', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at)
    VALUES ('account-2', '${OTHER_USER_ID}', 'bank-2', 'Theirs', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('product-2', '${OTHER_USER_ID}', 'account-2', 'checking', 'Theirs', 'COP', 1);
    INSERT INTO recurring_expense
      (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('rec-theirs', '${OTHER_USER_ID}', 'Their rent', 100000, 'COP', 'product-2', 'category-1', 'monthly', '2026-01-10', '2026-03-10', 1, 1);
    INSERT INTO "transaction"
      (id, user_id, type, amount_cents, currency, product_id, category_id, recurring_expense_id, occurred_at)
    VALUES ('tx-theirs', '${OTHER_USER_ID}', 'expense', 100000, 'COP', 'product-2', 'category-1', 'rec-theirs', 1767225600000);
  `);
};

const intoSavings = (
  id: string,
  to: { type: 'product' | 'cash_wallet'; id: string } = { type: 'product', id: 'savings-1' },
) => ({ id, to, history: 'keep' }) as const;

/** A conversion that wrote, narrowed out of the preview answer. */
const wrote = (result: Awaited<ReturnType<typeof convertRecurringExpense>>) => {
  if ('preview' in result) assert.fail('a conversion answers with what it wrote');
  return result;
};

/** The same conversion, asking for the past movements to become transfers too (S7). */
const convertingHistory = (id: string) => ({ ...intoSavings(id), history: 'convert' }) as const;

const count = (sqlite: Sqlite, table: string) =>
  (sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

const expenseRow = (sqlite: Sqlite, id: string) =>
  sqlite.prepare('SELECT active FROM recurring_expense WHERE id = ?').get(id) as { active: number } | undefined;

const linkOf = (sqlite: Sqlite, id: string) =>
  (
    sqlite.prepare('SELECT recurring_expense_id FROM "transaction" WHERE id = ?').get(id) as {
      recurring_expense_id: string | null;
    }
  ).recurring_expense_id;

test('converting a product-source expense writes the transfer, deactivates it and unlinks its movements', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);

  const result = wrote(await convertRecurringExpense(db, USER_ID, intoSavings('rec-1')));

  const row = sqlite.prepare('SELECT * FROM recurring_transfer').get() as Record<string, unknown>;
  assert.equal(row.id, result.recurringTransferId);
  assert.equal(row.user_id, USER_ID);
  assert.equal(row.name, 'Rent');
  assert.equal(row.amount_cents, 200000);
  assert.equal(row.currency, 'COP');
  assert.equal(row.from_product_id, 'product-1');
  assert.equal(row.from_cash_wallet_id, null);
  assert.equal(row.to_product_id, 'savings-1');
  assert.equal(row.to_cash_wallet_id, null);
  assert.equal(row.frequency, 'monthly');
  assert.equal(row.starts_on, '2026-01-10');
  assert.equal(row.next_due_on, '2026-03-10');
  assert.equal(row.active, 1);
  assert.equal(row.converted_from_id, 'rec-1');
  // Nothing was announced for this one yet, so the new row announces its due date for the first time.
  assert.equal(row.notified_on, null);

  // The expense row is kept (history) but no longer runs.
  assert.equal(expenseRow(sqlite, 'rec-1')?.active, 0);
  // Its past movements stay expenses with their amounts, and only lose the link.
  const past = sqlite
    .prepare("SELECT id, type, amount_cents FROM \"transaction\" WHERE id IN ('tx-1', 'tx-2') ORDER BY id")
    .all() as Record<string, unknown>[];
  assert.deepEqual(
    past.map((movement) => [movement.id, movement.type, movement.amount_cents]),
    [
      ['tx-1', 'expense', 200000],
      ['tx-2', 'expense', 200000],
    ],
  );
  assert.equal(linkOf(sqlite, 'tx-1'), null);
  assert.equal(linkOf(sqlite, 'tx-2'), null);
  // A movement that was never linked, and another definition's movement, are left alone.
  assert.equal(linkOf(sqlite, 'tx-free'), null);
  assert.equal(linkOf(sqlite, 'tx-card'), 'rec-card');
});

test('the movements it unlinked can be converted into a transfer afterwards', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);

  // While the expense is live, its movement is refused, which is the block the conversion lifts.
  await assert.rejects(
    convertToTransfer(db, USER_ID, { transactionId: 'tx-1', otherSide: { type: 'cash_wallet', id: 'wallet-1' } }),
    {
      code: 'transaction_recurring_not_convertible',
      status: 409,
    },
  );
  assert.equal(count(sqlite, 'transfer'), 0);

  await convertRecurringExpense(db, USER_ID, intoSavings('rec-1'));

  const converted = await convertToTransfer(db, USER_ID, {
    transactionId: 'tx-1',
    otherSide: { type: 'cash_wallet', id: 'wallet-1' },
  });
  const transfer = sqlite.prepare('SELECT * FROM transfer WHERE id = ?').get(converted.transferId) as Record<
    string,
    unknown
  >;
  assert.equal(transfer.from_product_id, 'product-1');
  assert.equal(transfer.to_cash_wallet_id, 'wallet-1');
  assert.equal(transfer.sent_amount_cents, 200000);
  assert.equal(sqlite.prepare('SELECT id FROM "transaction" WHERE id = \'tx-1\'').get(), undefined);
});

test('a converted expense keeps the due date the bill already announced', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);
  // The bill reminder already announced the due date the expense is waiting on.
  sqlite.exec(
    `UPDATE recurring_expense SET notified_on = '2026-03-10', push_notified_on = '2026-03-10' WHERE id = 'rec-1'`,
  );

  await convertRecurringExpense(db, USER_ID, intoSavings('rec-1'));

  const row = sqlite
    .prepare('SELECT next_due_on, notified_on, push_notified_on FROM recurring_transfer')
    .get() as Record<string, unknown>;
  // The same due date is still being waited on, so it must not be announced a second time as a transfer.
  assert.equal(row.next_due_on, '2026-03-10');
  assert.equal(row.notified_on, '2026-03-10');
  assert.equal(row.push_notified_on, '2026-03-10');
});

test('converting a history keeps the push stamp of the due date too', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  sqlite.exec(
    `UPDATE recurring_expense SET notified_on = '2026-03-10', push_notified_on = '2026-03-10' WHERE id = 'rec-1'`,
  );

  await convertRecurringExpense(createDb(d1), USER_ID, convertingHistory('rec-1'));

  const row = sqlite.prepare('SELECT notified_on, push_notified_on FROM recurring_transfer').get() as Record<
    string,
    unknown
  >;
  assert.equal(row.notified_on, '2026-03-10');
  assert.equal(row.push_notified_on, '2026-03-10');
});

test('a card-sourced expense is refused and nothing changes', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);

  await assert.rejects(convertRecurringExpense(db, USER_ID, intoSavings('rec-card')), {
    code: 'recurring_transfer_card_origin',
    status: 400,
  });

  assert.equal(count(sqlite, 'recurring_transfer'), 0);
  assert.equal(count(sqlite, 'transfer'), 0);
  assert.equal(expenseRow(sqlite, 'rec-card')?.active, 1);
  assert.equal(linkOf(sqlite, 'tx-card'), 'rec-card');
});

test("another user's expense is not found and nothing is written", async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);

  await assert.rejects(convertRecurringExpense(db, USER_ID, intoSavings('rec-theirs')), {
    code: 'recurring_not_found',
    status: 404,
  });
  // Asking for the history too never reaches another user's rows either.
  await assert.rejects(convertRecurringExpense(db, USER_ID, convertingHistory('rec-theirs')), {
    code: 'recurring_not_found',
    status: 404,
  });

  assert.equal(count(sqlite, 'recurring_transfer'), 0);
  assert.equal(count(sqlite, 'transfer'), 0);
  assert.equal(expenseRow(sqlite, 'rec-theirs')?.active, 1);
  assert.equal(linkOf(sqlite, 'tx-theirs'), 'rec-theirs');
});

test('an inactive expense is refused and nothing changes', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);

  await assert.rejects(convertRecurringExpense(db, USER_ID, intoSavings('rec-off')), {
    code: 'recurring_inactive',
    status: 409,
  });

  assert.equal(count(sqlite, 'recurring_transfer'), 0);
  assert.equal(linkOf(sqlite, 'tx-off'), 'rec-off');
});

test('a destination the transfer cannot reach is refused', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);

  // The transfer carries one amount in one currency, so the destination has to hold it.
  await assert.rejects(
    convertRecurringExpense(db, USER_ID, intoSavings('rec-1', { type: 'product', id: 'savings-usd' })),
    {
      code: 'invalid_input',
      status: 400,
    },
  );
  // Moving money from a source into itself is not a transfer.
  await assert.rejects(
    convertRecurringExpense(db, USER_ID, intoSavings('rec-1', { type: 'product', id: 'product-1' })),
    {
      code: 'same_source',
      status: 400,
    },
  );

  assert.equal(count(sqlite, 'recurring_transfer'), 0);
  assert.equal(expenseRow(sqlite, 'rec-1')?.active, 1);
});

test('a failing transfer write leaves no half-converted state', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);
  sqlite.exec(`
    CREATE TRIGGER reject_recurring_transfer BEFORE INSERT ON recurring_transfer
    BEGIN SELECT RAISE(ABORT, 'recurring transfer write failed'); END
  `);

  const error = await convertRecurringExpense(db, USER_ID, intoSavings('rec-1')).catch((reason: unknown) => reason);
  let messages = '';
  for (let current: unknown = error; current instanceof Error; current = current.cause)
    messages += `${current.message}\n`;
  assert.match(messages, /recurring transfer write failed/);

  assert.equal(count(sqlite, 'recurring_transfer'), 0);
  assert.equal(expenseRow(sqlite, 'rec-1')?.active, 1);
  assert.equal(linkOf(sqlite, 'tx-1'), 'rec-1');
  assert.equal(linkOf(sqlite, 'tx-2'), 'rec-1');
});
