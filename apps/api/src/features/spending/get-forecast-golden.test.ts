import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getForecast } = await import('./get-forecast.ts');

afterEach(() => mock.timers.reset());

const at = (iso: string) => Date.parse(iso);

/**
 * Every input of the forecast at once: past movements, an overdue statement partly paid, one still
 * to come, one due next month, bills, incomes, and a pace made of ordinary, spread, foreign and
 * excluded expenses. The numbers were read before safe to spend was removed (#141).
 */
test('a month with every kind of input keeps its exact numbers', async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-20T15:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES ('savings-1', 'user-1', 'account-1', 'savings', 'Savings', 'COP', 1);
    UPDATE card SET statement_day = 30, due_day = 18 WHERE id = 'card-1';
    INSERT INTO card (id, user_id, product_id, kind, name, statement_day, due_day, created_at) VALUES
      ('card-2', 'user-1', 'product-1', 'credit', 'Second', 9, 25, 1),
      ('card-3', 'user-1', 'product-1', 'credit', 'Third', 15, 5, 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, primary_amount_cents, product_id, card_id, category_id, installment_months, excluded, occurred_at, created_at) VALUES
      ('salary', 'user-1', 'income', 300000000, 'COP', NULL, 'product-1', NULL, 'category-1', NULL, 0, ${at('2026-10-02T12:00:00Z')}, 1),
      ('saved', 'user-1', 'income', 50000000, 'COP', NULL, 'savings-1', NULL, 'category-1', NULL, 0, ${at('2026-09-02T12:00:00Z')}, 1),
      ('food', 'user-1', 'expense', 12000000, 'COP', NULL, 'product-1', NULL, 'category-1', NULL, 0, ${at('2026-10-10T12:00:00Z')}, 1),
      ('spread', 'user-1', 'expense', 60000000, 'COP', NULL, NULL, 'card-1', 'category-1', 6, 0, ${at('2026-08-15T12:00:00Z')}, 1),
      ('foreign', 'user-1', 'expense', 10000, 'USD', 40000000, NULL, 'card-1', 'category-1', NULL, 0, ${at('2026-10-05T12:00:00Z')}, 1),
      ('excluded', 'user-1', 'expense', 5000000, 'COP', NULL, 'product-1', NULL, 'category-1', NULL, 1, ${at('2026-10-12T12:00:00Z')}, 1);
    INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at) VALUES
      ('overdue', 'user-1', 'card-1', '2026-09-30', '2026-10-18', 30000000, 1),
      ('coming', 'user-1', 'card-2', '2026-10-09', '2026-10-25', 15000000, 1),
      ('next-month', 'user-1', 'card-3', '2026-10-15', '2026-11-05', 99000000, 1);
    INSERT INTO transfer (id, user_id, from_product_id, to_card_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, received_at, created_at) VALUES
      ('payment', 'user-1', 'product-1', 'card-1', 10000000, 'COP', 10000000, 'COP', ${at('2026-10-14T12:00:00Z')}, ${at('2026-10-14T12:00:00Z')}, 1);
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, card_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES
      ('rent', 'user-1', 'Rent', 80000000, 'COP', 'product-1', NULL, 'category-1', 'monthly', '2026-09-28', '2026-10-28', 1, 1),
      ('gym', 'user-1', 'Gym', 2000000, 'COP', 'product-1', NULL, 'category-1', 'weekly', '2026-10-01', '2026-10-15', 1, 1),
      ('on-card', 'user-1', 'Music', 1700000, 'COP', NULL, 'card-1', 'category-1', 'monthly', '2026-09-23', '2026-10-23', 1, 1);
    INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at) VALUES
      ('save', 'user-1', 'Save', 20000000, 'COP', 'product-1', 'savings-1', 'monthly', '2026-09-26', '2026-10-26', 1, 1);
    INSERT INTO savings_goal (id, user_id, name, target_cents, currency, target_date, active, created_at) VALUES ('goal', 'user-1', 'Trip', 90000000, 'COP', '2026-12-31', 1, 1);
    INSERT INTO expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at) VALUES ('bonus', 'user-1', 'Bonus', 25000000, 'COP', 'irregular', '2026-10-30', 1, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);
  const { history, days, ...summary } = result;

  // 620,000 COP over 20 days: 120,000 in food, 100,000 of the spread one, 400,000 of the foreign one.
  assert.deepEqual(summary, {
    currency: 'COP',
    day: '2026-10-20',
    periodEnd: '2026-10-31',
    dailyAverage: 31_000,
    daysElapsed: 20,
    lowest: { day: '2026-10-29', balance: 1_741_000 },
  });
  assert.deepEqual(
    history.map((point) => point.balance),
    [
      500_000,
      ...Array(8).fill(3_500_000),
      ...Array(2).fill(3_380_000),
      ...Array(2).fill(3_330_000),
      ...Array(7).fill(3_230_000),
    ],
  );
  assert.deepEqual(
    days.map((point) => [point.day, point.balance]),
    [
      ['2026-10-20', 3_010_000],
      ['2026-10-21', 2_979_000],
      ['2026-10-22', 2_928_000],
      ['2026-10-23', 2_897_000],
      ['2026-10-24', 2_866_000],
      ['2026-10-25', 2_685_000],
      ['2026-10-26', 2_654_000],
      ['2026-10-27', 2_623_000],
      ['2026-10-28', 1_792_000],
      ['2026-10-29', 1_741_000],
      ['2026-10-30', 1_960_000],
      ['2026-10-31', 1_929_000],
    ],
  );
});
