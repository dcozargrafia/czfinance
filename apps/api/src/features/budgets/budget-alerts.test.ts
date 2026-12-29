import assert from 'node:assert/strict';
import { createECDH, generateKeyPairSync } from 'node:crypto';
import { afterEach, mock, test, type TestContext } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { setBudget } = await import('./set-budget.ts');
const { pushEffects } = await import('../push/send-push.ts');
const { createTransaction } = await import('../transactions/create-transaction.ts');
const { importTransactions } = await import('../transactions/import-transactions.ts');
const { updateTransaction } = await import('../transactions/update-transaction.ts');
const { confirmRecurringExpense } = await import('../recurring-expenses/confirm-recurring-expense.ts');

afterEach(() => mock.timers.reset());

const vapid = () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const { x, y, d } = privateKey.export({ format: 'jwk' });
  const publicKey = Buffer.concat([Buffer.of(4), Buffer.from(x!, 'base64url'), Buffer.from(y!, 'base64url')]);
  return { subject: 'mailto:push@example.com', publicKey: publicKey.toString('base64url'), privateKey: d! };
};

/**
 * A user in mid-October with a 1,000 COP budget on Food and one device. Only budget pushes reach the
 * device: the "movement recorded" push is silenced, so every request the device gets is an alert.
 */
function setup(t: TestContext, { devices = 1 } = {}) {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T15:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-2', 'user-1', 'Fun', 'expense', 1);
    INSERT INTO budget (id, user_id, category_id, amount_cents, currency, created_at)
    VALUES ('budget-1', 'user-1', 'category-1', 100000, 'COP', 1), ('budget-2', 'user-1', 'category-2', 50000, 'COP', 1);
  `);
  const addDevice = (id: string) =>
    sqlite
      .prepare(
        'INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, 1)',
      )
      .run(
        id,
        USER_ID,
        `https://push.example.com/${id}`,
        createECDH('prime256v1').generateKeys().toString('base64url'),
        Buffer.alloc(16).toString('base64url'),
      );
  for (let i = 0; i < devices; i++) addDevice(`sub-${i}`);
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 201 }));
  const db = createDb(d1);
  const real = pushEffects(undefined, db, USER_ID, 'es', vapid());
  const effects = { notify: () => {}, checkBudgets: real.checkBudgets };
  return { sqlite, db, effects, fetch, addDevice };
}

const expense = (amount: number, categoryId = 'category-1', extra: { excluded?: boolean } = {}) => ({
  type: 'expense' as const,
  amount,
  source: { type: 'product' as const, id: 'product-1' },
  categoryId,
  ...extra,
});

test('crossing 80% of a budget pushes once, and a second expense in the same band does not repeat it', async (t) => {
  const { db, effects, fetch } = setup(t);

  await createTransaction(db, USER_ID, expense(700), {}, effects);
  assert.equal(fetch.mock.callCount(), 0);
  await createTransaction(db, USER_ID, expense(100), {}, effects);
  assert.equal(fetch.mock.callCount(), 1);
  await createTransaction(db, USER_ID, expense(100), {}, effects);
  assert.equal(fetch.mock.callCount(), 1);
});

test('crossing 100% pushes once more after the 80% alert', async (t) => {
  const { db, effects, fetch } = setup(t);

  await createTransaction(db, USER_ID, expense(850), {}, effects);
  await createTransaction(db, USER_ID, expense(150), {}, effects);
  await createTransaction(db, USER_ID, expense(10), {}, effects);

  assert.equal(fetch.mock.callCount(), 2);
});

test('an expense that jumps past 100% sends one push, and editing it back below the limit sends none', async (t) => {
  const { db, effects, fetch } = setup(t);

  const created = await createTransaction(db, USER_ID, expense(1100), {}, effects);
  assert.equal(fetch.mock.callCount(), 1);
  await updateTransaction(db, USER_ID, created.id, { amount: 850 }, effects);
  assert.equal(fetch.mock.callCount(), 1);
});

test('raising a budget lets it warn again the same month, and saving it unchanged does not (#187)', async (t) => {
  const { sqlite, db, effects, fetch } = setup(t);
  sqlite.exec(`INSERT INTO user_currency (user_id, code, created_at) VALUES ('user-1', 'COP', 1)`);

  await createTransaction(db, USER_ID, expense(850), {}, effects);
  await setBudget(db, USER_ID, { categoryId: 'category-1', amount: 1000 });
  await createTransaction(db, USER_ID, expense(10), {}, effects);
  assert.equal(fetch.mock.callCount(), 1);

  await setBudget(db, USER_ID, { categoryId: 'category-1', amount: 2000 });
  await createTransaction(db, USER_ID, expense(800), {}, effects);
  assert.equal(fetch.mock.callCount(), 2);
});

test('editing an expense across a threshold alerts', async (t) => {
  const { db, effects, fetch } = setup(t);

  const created = await createTransaction(db, USER_ID, expense(100), {}, effects);
  await updateTransaction(db, USER_ID, created.id, { amount: 900 }, effects);

  assert.equal(fetch.mock.callCount(), 1);
});

test('a bulk import sends one push per budget and threshold, not one per row', async (t) => {
  const { db, effects, fetch } = setup(t);
  const row = (amount: number, categoryId: string, title: string) => ({
    type: 'expense' as const,
    amount,
    occurredAt: '2026-10-10',
    categoryId,
    title,
  });

  const result = await importTransactions(
    db,
    USER_ID,
    'es',
    {
      source: { type: 'product', id: 'product-1' },
      dryRun: false,
      rows: [
        row(300, 'category-1', 'a'),
        row(300, 'category-1', 'b'),
        row(300, 'category-1', 'c'),
        row(300, 'category-2', 'd'),
        row(300, 'category-2', 'e'),
      ],
    },
    effects,
  );

  assert.equal(result.created, 5);
  assert.equal(fetch.mock.callCount(), 2);
});

test('confirming a recurring expense that crosses a threshold alerts', async (t) => {
  const { sqlite, db, effects, fetch } = setup(t);
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('rec-1', 'user-1', 'Rent', 90000, 'COP', 'product-1', 'category-1', 'monthly', '2026-10-01', '2026-10-01', 1, 1)
  `);

  await confirmRecurringExpense(db, USER_ID, { id: 'rec-1' }, effects);

  assert.equal(fetch.mock.callCount(), 1);
});

test('a "No cuenta" expense never counts toward the budget', async (t) => {
  const { db, effects, fetch } = setup(t);

  await createTransaction(db, USER_ID, expense(900, 'category-1', { excluded: true }), {}, effects);
  await createTransaction(db, USER_ID, expense(100), {}, effects);

  assert.equal(fetch.mock.callCount(), 0);
});

test('without devices the write succeeds and the month stays open, so the next expense after enabling alerts', async (t) => {
  const { db, effects, fetch, addDevice } = setup(t, { devices: 0 });

  const created = await createTransaction(db, USER_ID, expense(850), {}, effects);
  assert.equal(created.type, 'expense');
  assert.equal(fetch.mock.callCount(), 0);

  addDevice('late');
  await createTransaction(db, USER_ID, expense(10), {}, effects);
  assert.equal(fetch.mock.callCount(), 1);
});

test('a failing push service never fails the write', async (t) => {
  const { db, effects, fetch } = setup(t);
  fetch.mock.mockImplementation(async () => {
    throw new Error('network down');
  });
  t.mock.method(console, 'error', () => {});

  const created = await createTransaction(db, USER_ID, expense(900), {}, effects);

  assert.equal(created.type, 'expense');
});
