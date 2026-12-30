import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { listExpectedIncomes } = await import('../expected-incomes/list-expected-incomes.ts');
const { getForecast } = await import('./get-forecast.ts');

// Mid-October in Bogota: the forecast runs from the 15th to the 14th of November.
const pinClock = () => mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T15:00:00Z') });
afterEach(() => mock.timers.reset());

// The 10,000 COP the user holds on the 15th: an income of it, booked on the 2nd.
const seedBalance = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at) VALUES ('income-1', 'user-1', 'income', 1000000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-10-02T12:00:00Z')}, 1);
  `);

// A monthly bill of 3,000 COP, due on the given date, started the month before.
const seedRent = (sqlite: DatabaseSync, nextDueOn: string) =>
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES ('rent-1', 'user-1', 'Rent', 300000, 'COP', 'product-1', 'category-1', 'monthly', '2026-09-20', '${nextDueOn}', 1, 1);
  `);

const balancesOf = (result: Awaited<ReturnType<typeof getForecast>>) => result.days.map((point) => point.balance);

// Ben, with a card of his own: the other user whose bills must not move Ana's forecast.
const seedOtherUser = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Ben', 'ben@example.com', 1, 1, 1);
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-2', 'user-2', 'Bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('account-2', 'user-2', 'bank-2', 'Checking', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES ('product-2', 'user-2', 'account-2', 'checking', 'Card', 'COP', 1);
    INSERT INTO card (id, user_id, product_id, kind, name, created_at) VALUES ('card-2', 'user-2', 'product-2', 'credit', 'Visa', 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-2', 'user-2', 'Food', 'expense', 1);
  `);

test('the first point is the balance today', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);

  const result = await getForecast(createDb(d1), USER_ID);

  assert.equal(result.day, '2026-10-15');
  assert.equal(result.periodEnd, '2026-11-14');
  assert.equal(result.days[0]?.day, '2026-10-15');
  assert.equal(result.days[0]?.balance, 10_000);
});

test('the actual balance stops at now, and a movement later today is in the point of today', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at)
    VALUES ('future-booking', 'user-1', 'income', 500000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-10-15T16:00:00Z')}, 1);
    INSERT INTO balance_adjustment (id, user_id, product_id, currency, observed_balance_cents, delta_cents, adjusted_at, created_at)
    VALUES ('future-fix', 'user-1', 'product-1', 'COP', 6000000, 4500000, ${Date.parse('2026-10-16T12:00:00Z')}, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  assert.deepEqual(result.history[0], { day: '2026-10-01', balance: 0 });
  assert.deepEqual(result.history.at(-1), { day: '2026-10-15', balance: 10_000 });
  // The 5,000 booked for 11:00 arrive today, once; the correction dated tomorrow is no money moving (D2).
  assert.deepEqual(balancesOf(result), Array(31).fill(15_000));
});

test('a payday that arrived is not doubled, a late income is told and not counted, and today’s and later ones are (#247)', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  sqlite.exec(`
    INSERT INTO expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at)
    VALUES
      ('salary', 'user-1', 'Salary', 1000000, 'COP', 'weekly', '2026-10-08', 1, 1),
      ('overdue', 'user-1', 'Overdue', 200000, 'COP', 'irregular', '2026-10-14', 1, 1),
      ('today', 'user-1', 'Today', 400000, 'COP', 'irregular', '2026-10-15', 1, 1),
      ('later', 'user-1', 'Later', 800000, 'COP', 'irregular', '2026-10-16', 1, 1);
    UPDATE expected_income SET settled_on = '2026-10-14' WHERE id = 'salary';
    UPDATE \`transaction\` SET occurred_at = ${Date.parse('2026-10-15T15:00:00Z')}, expected_income_id = 'salary',
      paid_due_on = '2026-10-15' WHERE id = 'income-1';
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  assert.deepEqual(balancesOf(result), [
    14_000,
    ...Array(6).fill(22_000),
    ...Array(7).fill(32_000),
    ...Array(7).fill(42_000),
    ...Array(7).fill(52_000),
    ...Array(3).fill(62_000),
  ]);
  assert.deepEqual(result.lateIncomes, [{ id: 'overdue', name: 'Overdue', amount: 2000, expectedOn: '2026-10-14' }]);
});

test('a monthly income retains its raw month-end anchor after February clamps the displayed payday', async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-28T15:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at)
    VALUES ('salary', 'user-1', 'Salary', 1000000, 'COP', 'monthly', '2026-01-31', 1, 1);
  `);
  const db = createDb(d1);
  const [income] = await listExpectedIncomes(db, USER_ID);
  assert.equal(income?.anchorOn, '2026-01-31');
  assert.deepEqual(balancesOf(await getForecast(db, USER_ID)), [0, 0, 0, ...Array(28).fill(10_000)]);
});

test('an overdue bill lowers the balance on today, once', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  // Due on the 5th and still unpaid: it takes its money today, and no day after.
  seedRent(sqlite, '2026-10-05');

  const result = await getForecast(createDb(d1), USER_ID);

  // From the 15th on, each day at 7,000 once the overdue bill is paid.
  assert.deepEqual(balancesOf(result), Array(31).fill(7_000));
});

test('a bill due later in the month lowers the balance from its day on', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  seedRent(sqlite, '2026-10-20');

  const result = await getForecast(createDb(d1), USER_ID);

  const before = result.days.filter((point) => point.day < '2026-10-20');
  const from = result.days.filter((point) => point.day >= '2026-10-20');
  assert.ok(before.length > 0 && from.length > 0);
  assert.ok(before.every((point) => point.balance === 10_000));
  assert.ok(from.every((point) => point.balance === 7_000));
});

test('the forecast projects cash-funded recurring bills but not credit-card-funded bills', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  seedRent(sqlite, '2026-10-20');
  sqlite.exec(`
    INSERT INTO card (id, user_id, product_id, kind, name, created_at) VALUES ('debit', 'user-1', 'product-1', 'debit', 'Debit', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet', 'user-1', 'Cash', 'COP', 1);
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, cash_wallet_id,
      category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES
      ('credit', 'user-1', 'Credit', 400000, 'COP', 'card-1', NULL, 'category-1', 'monthly', '2026-09-20', '2026-10-20', 1, 1),
      ('debit', 'user-1', 'Debit', 100000, 'COP', 'debit', NULL, 'category-1', 'monthly', '2026-09-20', '2026-10-20', 1, 1),
      ('cash', 'user-1', 'Cash', 200000, 'COP', NULL, 'wallet', 'category-1', 'monthly', '2026-09-20', '2026-10-20', 1, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  assert.deepEqual(balancesOf(result), [...Array(5).fill(10_000), ...Array(26).fill(4_000)]);
});

test("another user's bill is not in the forecast", async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  seedOtherUser(sqlite);
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES ('rent-2', 'user-2', 'Rent', 300000, 'COP', 'product-2', 'category-2', 'monthly', '2026-09-20', '2026-10-05', 1, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  assert.deepEqual(balancesOf(result), Array(31).fill(10_000));
});

test('the lowest point is the day the balance is lowest, even when it recovers after', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  // A 15,000 COP bill on the 20th takes the balance under zero; a 20,000 COP income on the 25th lifts it.
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES ('rent-1', 'user-1', 'Rent', 1500000, 'COP', 'product-1', 'category-1', 'monthly', '2026-09-20', '2026-10-20', 1, 1);
    INSERT INTO expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at) VALUES ('salary-1', 'user-1', 'Salary', 2000000, 'COP', 'irregular', '2026-10-25', 1, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  assert.deepEqual(result.lowest, { day: '2026-10-20', balance: -5_000 });
  assert.equal(result.days.at(-1)?.balance, 15_000);
});

test("a card statement leaves on its payment day, and the card's debt never moves the line", async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  // 4,000 still asked for by the statement, due on the 20th. The debt itself is far larger.
  sqlite.exec(`
    INSERT INTO balance_adjustment (id, user_id, card_id, currency, observed_balance_cents, delta_cents, adjusted_at, created_at) VALUES ('debt-1', 'user-1', 'card-1', 'COP', 500000000, 500000000, ${Date.parse('2026-10-01T12:00:00Z')}, 1);
    INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at) VALUES ('statement-1', 'user-1', 'card-1', '2026-09-30', '2026-10-20', 400000, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  const before = result.days.filter((point) => point.day < '2026-10-20');
  const from = result.days.filter((point) => point.day >= '2026-10-20');
  assert.ok(before.every((point) => point.balance === 10_000));
  assert.ok(from.every((point) => point.balance === 6_000));
});
