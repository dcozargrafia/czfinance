import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppError } from '../../shared/errors.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { convertRecurringExpense } = await import('./convert-recurring-expense.ts');
const { undoTransferConversion } = await import('../transfers/undo-transfer-conversion.ts');

// S7, "convert the history too": every movement the recurring expense already confirmed becomes the
// transfer it should have been, all of them or none, and each one stays undoable on its own.

type Sqlite = ReturnType<typeof openTestDb>['sqlite'];

/** The same conversion, asking for the past movements to become transfers too. */
const convertingHistory = (id: string) =>
  ({ id, to: { type: 'product', id: 'savings-1' }, history: 'convert' }) as const;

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

/** The world a history rewrite needs: one product, one savings account, one recurring expense, its movements. */
const seed = (sqlite: Sqlite) => {
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('savings-1', '${USER_ID}', 'account-1', 'savings', 'Savings', 'COP', 1);

    INSERT INTO recurring_expense
      (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES
      ('rec-1', '${USER_ID}', 'Rent', 200000, 'COP', 'product-1', 'category-1', 'monthly', '2026-01-10', '2026-03-10', 1, 1);

    INSERT INTO "transaction"
      (id, user_id, type, amount_cents, currency, product_id, category_id, recurring_expense_id, occurred_at)
    VALUES
      ('tx-1', '${USER_ID}', 'expense', 200000, 'COP', 'product-1', 'category-1', 'rec-1', 1767225600000),
      ('tx-2', '${USER_ID}', 'expense', 200000, 'COP', 'product-1', 'category-1', 'rec-1', 1769817600000),
      ('tx-free', '${USER_ID}', 'expense', 30000, 'COP', 'product-1', 'category-1', NULL, 1770000000000);
  `);
};

/** Every row a conversion may write, read whole so a before/after comparison proves nothing moved. */
const snapshot = (sqlite: Sqlite) =>
  Object.fromEntries(
    ['transaction', 'transfer', 'recurring_expense', 'recurring_transfer'].map((table) => [
      table,
      sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all(),
    ]),
  );

/** One more past movement of the seeded recurring expense, on its own day. */
const addMovement = (sqlite: Sqlite, index: number, over: { installmentMonths?: number } = {}) => {
  const id = `tx-more-${index}`;
  sqlite
    .prepare(
      `INSERT INTO "transaction"
        (id, user_id, type, amount_cents, currency, product_id, category_id, recurring_expense_id,
         installment_months, occurred_at)
        VALUES (?, ?, 'expense', 200000, 'COP', 'product-1', 'category-1', 'rec-1', ?, ?)`,
    )
    .run(id, USER_ID, over.installmentMonths ?? null, 1770000000000 + index * 86_400_000);
  return id;
};

test('converting the history turns every linked movement into a transfer into the destination', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);

  const result = await convertRecurringExpense(db, USER_ID, convertingHistory('rec-1'));

  if ('preview' in result) assert.fail('a conversion answers with what it wrote');
  assert.equal(result.convertedMovements, 2);
  // Each past movement became the transfer it should have been: same source, destination and money.
  const transfers = sqlite.prepare('SELECT * FROM transfer ORDER BY sent_at').all() as Record<string, unknown>[];
  assert.deepEqual(
    transfers.map((row) => [
      row.from_product_id,
      row.to_product_id,
      row.sent_amount_cents,
      row.sent_currency,
      row.sent_at,
    ]),
    [
      ['product-1', 'savings-1', 200000, 'COP', 1767225600000],
      ['product-1', 'savings-1', 200000, 'COP', 1769817600000],
    ],
  );
  // They are converted movements, so each one can be undone like any other.
  assert.ok(transfers.every((row) => typeof row.converted_from === 'string'));
  // Nothing is left counting as an expense, and the movements nobody linked stay expenses.
  assert.deepEqual(
    (sqlite.prepare('SELECT id FROM "transaction" ORDER BY id').all() as { id: string }[]).map((row) => row.id),
    ['tx-free'],
  );
  // The expense stops and the new row keeps the audit trail.
  assert.equal(expenseRow(sqlite, 'rec-1')?.active, 0);
  const row = sqlite.prepare('SELECT active, converted_from_id FROM recurring_transfer').get() as Record<
    string,
    unknown
  >;
  assert.equal(row.active, 1);
  assert.equal(row.converted_from_id, 'rec-1');
});

test('a history with one movement that cannot be converted converts nothing at all', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);
  const blocked = addMovement(sqlite, 0, { installmentMonths: 3 });
  const before = snapshot(sqlite);

  await assert.rejects(convertRecurringExpense(db, USER_ID, convertingHistory('rec-1')), (error: AppError) => {
    // The refusal names how many movements it would rewrite and which one blocks it.
    assert.equal(error.code, 'transaction_installment_not_convertible');
    assert.equal(error.status, 409);
    assert.deepEqual(error.issues, {
      total: 3,
      refused: [{ id: blocked, code: 'transaction_installment_not_convertible' }],
    });
    return true;
  });
  assert.deepEqual(snapshot(sqlite), before);
});

test('the preview says what converting the history would rewrite and writes nothing', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);
  const before = snapshot(sqlite);

  const result = await convertRecurringExpense(db, USER_ID, { ...convertingHistory('rec-1'), preview: true });

  assert.deepEqual(result, { preview: { movements: 2, totalCents: 400000, currency: 'COP' } });
  assert.deepEqual(snapshot(sqlite), before);
});

test('the preview refuses the same history the conversion would refuse', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);
  addMovement(sqlite, 0, { installmentMonths: 3 });
  const before = snapshot(sqlite);

  await assert.rejects(convertRecurringExpense(db, USER_ID, { ...convertingHistory('rec-1'), preview: true }), {
    code: 'transaction_installment_not_convertible',
    status: 409,
  });
  assert.deepEqual(snapshot(sqlite), before);
});

test('a history of eighteen movements converts in one batch', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);
  // The two the seed already links plus sixteen: the most one batch can rewrite.
  for (let index = 0; index < 16; index += 1) addMovement(sqlite, index);

  const result = await convertRecurringExpense(db, USER_ID, convertingHistory('rec-1'));

  if ('preview' in result) assert.fail('a conversion answers with what it wrote');
  assert.equal(result.convertedMovements, 18);
  assert.equal(count(sqlite, 'transfer'), 18);
});

test('a history longer than one batch can rewrite is refused instead of being split', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);
  // One past the limit: rewriting the rest in a second batch could leave the history half converted.
  for (let index = 0; index < 17; index += 1) addMovement(sqlite, index);
  const before = snapshot(sqlite);

  await assert.rejects(convertRecurringExpense(db, USER_ID, convertingHistory('rec-1')), (error: AppError) => {
    assert.equal(error.code, 'recurring_conversion_history_too_long');
    assert.equal(error.status, 400);
    assert.deepEqual(error.issues, { movements: 19, limit: 18 });
    return true;
  });
  assert.deepEqual(snapshot(sqlite), before);
});

test('a movement that changes under the conversion converts nothing at all', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  // Another request converts one of the movements in the instant between the planning read and the batch
  // that writes: the batch starts only when this database hands it the statements.
  const racing = createDb({
    ...d1,
    batch: async (statements: Parameters<typeof d1.batch>[0]) => {
      sqlite.prepare('DELETE FROM "transaction" WHERE id = ?').run('tx-2');
      return d1.batch(statements);
    },
  } as D1Database);

  await assert.rejects(convertRecurringExpense(racing, USER_ID, convertingHistory('rec-1')), {
    code: 'recurring_conversion_history_changed',
    status: 409,
  });

  // The batch rolled back whole: no transfer, no definition, and the expense still runs.
  assert.equal(count(sqlite, 'transfer'), 0);
  assert.equal(count(sqlite, 'recurring_transfer'), 0);
  assert.equal(expenseRow(sqlite, 'rec-1')?.active, 1);
  assert.equal(linkOf(sqlite, 'tx-1'), 'rec-1');
  assert.equal(sqlite.prepare('SELECT id FROM "transaction" WHERE id = \'tx-1\'').get()?.id, 'tx-1');
});

test('undo on one converted movement brings it back and leaves the rest converted', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seed(sqlite);
  const db = createDb(d1);
  await convertRecurringExpense(db, USER_ID, convertingHistory('rec-1'));
  const [first] = sqlite.prepare('SELECT id FROM transfer ORDER BY sent_at').all() as { id: string }[];

  await undoTransferConversion(db, USER_ID, first!.id);

  // The movement comes back exactly, still saying which recurring expense it belonged to.
  assert.deepEqual(
    {
      ...(sqlite
        .prepare('SELECT id, type, amount_cents, recurring_expense_id FROM "transaction" WHERE id = \'tx-1\'')
        .get() as Record<string, unknown>),
    },
    { id: 'tx-1', type: 'expense', amount_cents: 200000, recurring_expense_id: 'rec-1' },
  );
  // The other one stays a transfer: undoing one movement never rewrites the rest.
  assert.equal(count(sqlite, 'transfer'), 1);
  assert.equal(sqlite.prepare('SELECT id FROM "transaction" WHERE id = \'tx-2\'').get(), undefined);
});
