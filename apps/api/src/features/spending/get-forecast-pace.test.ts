import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { seedDemo } = await import('../demo/seed-demo.ts');
const { getForecast } = await import('./get-forecast.ts');

afterEach(() => mock.timers.reset());

type Expense = {
  cents: number;
  on: string;
  source?: 'product' | 'credit' | 'debit' | 'cash';
  userId?: string;
  currency?: string;
  recurringExpenseId?: string;
  installmentMonths?: number;
};

// The 3rd of October in Bogota, the first days of a month. Ana has a debit card, a wallet and a rent
// she confirms; Ben is the other user.
const openAna = () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-03T15:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO card (id, user_id, product_id, kind, name, created_at) VALUES ('debit', 'user-1', 'product-1', 'debit', 'Debit', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet', 'user-1', 'Cash', 'COP', 1);
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
      VALUES ('rent', 'user-1', 'Rent', 300000, 'COP', 'product-1', 'category-1', 'monthly', '2026-09-20', '2026-11-20', 1, 1);
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Ben', 'ben@example.com', 1, 1, 1);
  `);
  return { sqlite, db: createDb(d1) };
};

const seedExpense = (sqlite: DatabaseSync, expense: Expense) => {
  const source = expense.source ?? 'product';
  sqlite
    .prepare(
      "INSERT INTO `transaction` (id, user_id, type, amount_cents, currency, product_id, card_id, cash_wallet_id, category_id, recurring_expense_id, installment_months, occurred_at, created_at) VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, 'category-1', ?, ?, ?, 1)",
    )
    .run(
      crypto.randomUUID(),
      expense.userId ?? USER_ID,
      expense.cents,
      expense.currency ?? 'COP',
      source === 'product' ? 'product-1' : null,
      source === 'credit' ? 'card-1' : source === 'debit' ? 'debit' : null,
      source === 'cash' ? 'wallet' : null,
      expense.recurringExpenseId ?? null,
      expense.installmentMonths ?? null,
      Date.parse(expense.on.length === 10 ? `${expense.on}T17:00:00Z` : expense.on),
    );
};

// 70 COP in each of the four weeks before the 3rd of October: 10 a day.
const WEEKS = ['2026-09-05', '2026-09-12', '2026-09-19', '2026-09-26'];
const seedWeeks = (sqlite: DatabaseSync, expense: Partial<Expense> = {}) =>
  WEEKS.forEach((on) => seedExpense(sqlite, { cents: 7_000, on, ...expense }));

/** What the line loses from today to the end of the window: 30 days at the pace, with nothing else due. */
const projectedSpend = (result: Awaited<ReturnType<typeof getForecast>>) =>
  result.days[0]!.balance - result.days.at(-1)!.balance;

test('a rent paid by hand on the first days does not repeat every day (#176)', async () => {
  const { sqlite, db } = openAna();
  seedWeeks(sqlite);
  const before = await getForecast(db, USER_ID);
  seedExpense(sqlite, { cents: 90_000, on: '2026-10-01' });
  const after = await getForecast(db, USER_ID);

  assert.equal(projectedSpend(before), 10 * 30);
  assert.equal(projectedSpend(after), 10 * 30);
  // The rent is not lost: the balance the line starts from lacks it.
  assert.equal(before.days[0]!.balance - after.days[0]!.balance, 900);
});

test('a credit card purchase does not move the forecast, and its statement does (#176)', async () => {
  const { sqlite, db } = openAna();
  seedWeeks(sqlite);
  const before = await getForecast(db, USER_ID);
  seedWeeks(sqlite, { source: 'credit', cents: 50_000 });
  seedExpense(sqlite, { source: 'credit', cents: 120_000, installmentMonths: 12, on: '2026-10-02' });
  assert.deepEqual(await getForecast(db, USER_ID), before);

  sqlite.exec(
    "INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at) VALUES ('statement', 'user-1', 'card-1', '2026-09-30', '2026-10-20', 40000, 1)",
  );
  assert.equal(projectedSpend(await getForecast(db, USER_ID)), 10 * 30 + 400);
});

test('a debit card and cash are everyday spending like the account', async () => {
  for (const source of ['debit', 'cash'] as const) {
    const { sqlite, db } = openAna();
    seedWeeks(sqlite, { source });
    assert.equal((await getForecast(db, USER_ID)).dailyPace, 10, source);
    mock.timers.reset();
  }
});

test('a purchase in installments that left the account counts whole, in its week', async () => {
  const { sqlite, db } = openAna();
  seedWeeks(sqlite, { installmentMonths: 7 });
  assert.equal((await getForecast(db, USER_ID)).dailyPace, 10);
});

test("a confirmed bill, another currency and another user's spending are not in the pace", async () => {
  const { sqlite, db } = openAna();
  seedWeeks(sqlite);
  seedWeeks(sqlite, { cents: 90_000, recurringExpenseId: 'rent' });
  seedWeeks(sqlite, { cents: 90_000, source: 'credit', currency: 'USD' });
  seedWeeks(sqlite, { cents: 90_000, userId: 'user-2' });
  assert.equal((await getForecast(db, USER_ID)).dailyPace, 10);
});

test('a new account with a rent has no pace until three weeks have passed', async () => {
  const { sqlite, db } = openAna();
  seedExpense(sqlite, { cents: 90_000, on: '2026-10-01' });
  seedExpense(sqlite, { cents: 7_000, on: '2026-10-02' });
  const early = await getForecast(db, USER_ID);
  assert.equal(early.dailyPace, null);
  assert.equal(projectedSpend(early), 0);

  seedExpense(sqlite, { cents: 7_000, on: '2026-10-09' });
  seedExpense(sqlite, { cents: 7_000, on: '2026-10-16' });
  mock.timers.setTime(Date.parse('2026-10-22T15:00:00Z'));
  assert.equal((await getForecast(db, USER_ID)).dailyPace, 10);
});

test('the weeks turn at midnight on the clock of the user', async () => {
  const { sqlite, db } = openAna();
  // Bogota is five hours behind UTC: the first is still the 12th of September there, three weeks
  // ago to the day, and the second still the 2nd of October. In UTC there would be no pace.
  seedExpense(sqlite, { cents: 7_000, on: '2026-09-13T04:59:59Z' });
  seedExpense(sqlite, { cents: 7_000, on: '2026-10-03T04:59:59Z' });
  assert.equal((await getForecast(db, USER_ID)).dailyPace, 10);
});

test('the guest of the demo sees a believable pace on the day of the rent', async () => {
  const { sqlite, d1 } = openTestDb();
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-03T18:00:00Z') });
  sqlite.exec(
    "INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-1', 'Guest', 'guest@example.com', 1, 1, 1)",
  );
  const db = createDb(d1);
  await seedDemo(db, USER_ID, 'en');
  // It was 483.33: the rent of 1,450 over three days.
  assert.equal((await getForecast(db, USER_ID)).dailyPace, 6.42);
});
