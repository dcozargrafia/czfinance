import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { createRecurringTransfer } = await import('./create-recurring-transfer.ts');
const { recurringTransfer } = await import('./recurring-transfer.schema.ts');

/** User A's product, savings product and cash wallet, plus a product that belongs to user B. */
const seed = (sqlite: ReturnType<typeof openTestDb>['sqlite']) => {
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at)
    VALUES ('wallet-1', '${USER_ID}', 'Cash', 'COP', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('savings-1', '${USER_ID}', 'account-1', 'savings', 'Savings', 'COP', 1);
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
    VALUES ('user-2', 'Beto', 'beto@example.com', 1, 1, 1);
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-2', 'user-2', 'Their bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at)
    VALUES ('account-2', 'user-2', 'bank-2', 'Their account', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('product-2', 'user-2', 'account-2', 'savings', 'Theirs', 'COP', 1);
  `);
};

const monthly = {
  name: 'Savings',
  amountCents: 500_000,
  currency: 'COP',
  from: { type: 'product' as const, id: 'product-1' },
  to: { type: 'product' as const, id: 'savings-1' },
  frequency: 'monthly' as const,
  startsOn: '2026-03-10',
};

const countRows = (sqlite: ReturnType<typeof openTestDb>['sqlite']) =>
  (sqlite.prepare('SELECT count(*) AS n FROM recurring_transfer').get() as { n: number }).n;

test('a monthly transfer between two own products is created due on its first day', async () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  const db = createDb(d1);

  const created = await createRecurringTransfer(db, USER_ID, monthly);

  assert.equal(created.nextDueOn, '2026-03-10');
  const row = sqlite.prepare('SELECT * FROM recurring_transfer WHERE id = ?').get(created.id) as {
    from_product_id: string;
    to_product_id: string;
    amount_cents: number;
    frequency: string;
    active: number;
  };
  assert.equal(row.from_product_id, 'product-1');
  assert.equal(row.to_product_id, 'savings-1');
  assert.equal(row.amount_cents, 500_000);
  assert.equal(row.frequency, 'monthly');
  assert.equal(row.active, 1);
});

test('a transfer into a cash wallet is created with the wallet as its destination', async () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  const db = createDb(d1);

  const created = await createRecurringTransfer(db, USER_ID, {
    ...monthly,
    to: { type: 'cash_wallet', id: 'wallet-1' },
  });

  const row = sqlite
    .prepare('SELECT to_product_id, to_cash_wallet_id FROM recurring_transfer WHERE id = ?')
    .get(created.id) as {
    to_product_id: string | null;
    to_cash_wallet_id: string | null;
  };
  assert.equal(row.to_product_id, null);
  assert.equal(row.to_cash_wallet_id, 'wallet-1');
});

test('a card destination is rejected as invalid input and writes nothing', async () => {
  const { sqlite, request, signUp } = createTestApp();
  const { cookie } = await signUp('carla@example.com');
  const onboarded = await request('/api/onboarding', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      country: 'co',
      locale: 'es',
      timezone: 'America/Bogota',
      primaryCurrency: 'COP',
      currencies: [],
    }),
  });
  assert.equal(onboarded.status, 201);

  const res = await request('/api/recurring-transfers', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ ...monthly, to: { type: 'card', id: 'card-1' } }),
  });

  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { code: string }).code, 'invalid_input');
  assert.equal(countRows(sqlite), 0);
});

test('a source that belongs to another user is not found on either side and writes nothing', async () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  const db = createDb(d1);

  await assert.rejects(createRecurringTransfer(db, USER_ID, { ...monthly, to: { type: 'product', id: 'product-2' } }), {
    code: 'source_not_found',
    status: 404,
  });
  await assert.rejects(
    createRecurringTransfer(db, USER_ID, { ...monthly, from: { type: 'product', id: 'product-2' } }),
    { code: 'source_not_found', status: 404 },
  );
  assert.equal(countRows(sqlite), 0);
});

test('the same source on both sides is refused', async () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  const db = createDb(d1);

  await assert.rejects(createRecurringTransfer(db, USER_ID, { ...monthly, to: { type: 'product', id: 'product-1' } }), {
    code: 'same_source',
  });
  assert.equal(countRows(sqlite), 0);
});

test('the database itself refuses two origins or two destinations', async () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  const db = createDb(d1);
  // Drizzle wraps the engine's failure; the CHECK that stopped it is the cause.
  const refusedBy = (constraint: string) => (error: unknown) =>
    new RegExp(constraint).test(String((error as { cause?: unknown }).cause ?? error));

  await assert.rejects(
    db.insert(recurringTransfer).values({
      userId: USER_ID,
      name: 'Two origins',
      amountCents: 100_000,
      currency: 'COP',
      fromProductId: 'product-1',
      fromCashWalletId: 'wallet-1',
      toProductId: 'savings-1',
      frequency: 'monthly',
      startsOn: '2026-03-10',
      nextDueOn: '2026-03-10',
    }),
    refusedBy('recurring_transfer_one_origin'),
  );
  await assert.rejects(
    db.insert(recurringTransfer).values({
      userId: USER_ID,
      name: 'Two destinations',
      amountCents: 100_000,
      currency: 'COP',
      fromProductId: 'product-1',
      toProductId: 'savings-1',
      toCashWalletId: 'wallet-1',
      frequency: 'monthly',
      startsOn: '2026-03-10',
      nextDueOn: '2026-03-10',
    }),
    refusedBy('recurring_transfer_one_destination'),
  );
  await assert.rejects(
    db.insert(recurringTransfer).values({
      userId: USER_ID,
      name: 'No origin',
      amountCents: 100_000,
      currency: 'COP',
      toProductId: 'savings-1',
      frequency: 'monthly',
      startsOn: '2026-03-10',
      nextDueOn: '2026-03-10',
    }),
    refusedBy('recurring_transfer_one_origin'),
  );
  assert.equal(countRows(sqlite), 0);
});
