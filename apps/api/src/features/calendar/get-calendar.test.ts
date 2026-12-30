import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getCalendar } = await import('./get-calendar.ts');
const { getForecast } = await import('../spending/get-forecast.ts');

afterEach(() => mock.timers.reset());

test('the calendar leaves an excluded movement out of its spent and received totals', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, excluded, occurred_at, created_at) VALUES
      ('counted-expense', 'user-1', 'expense', 1000, 'COP', 'product-1', 'category-1', 0, ${Date.parse('2026-10-02T15:00:00Z')}, 1),
      ('counted-income', 'user-1', 'income', 2000, 'COP', 'product-1', 'category-1', 0, ${Date.parse('2026-10-02T15:00:00Z')}, 1),
      ('excluded-expense', 'user-1', 'expense', 5000, 'COP', 'product-1', 'category-1', 1, ${Date.parse('2026-10-02T15:00:00Z')}, 1),
      ('excluded-income', 'user-1', 'income', 7000, 'COP', 'product-1', 'category-1', 1, ${Date.parse('2026-10-02T15:00:00Z')}, 1);
  `);

  const calendar = await getCalendar(createDb(d1), USER_ID, 'en', { from: '2026-10-01', to: '2026-10-03' });

  assert.deepEqual(calendar.days, [{ day: '2026-10-02', currency: 'COP', spent: 10, received: 20 }]);
});

// Mid-October in Bogota; the card cuts on September 30th and is paid on October 20th.
const pinClock = (now = '2026-10-15T15:00:00Z') => mock.timers.enable({ apis: ['Date'], now: new Date(now) });
const OCTOBER = { from: '2026-10-01', to: '2026-11-01' };

const seedCycle = (sqlite: DatabaseSync) => {
  seedCardUser(sqlite);
  sqlite.exec(`UPDATE card SET statement_day = 30, due_day = 20 WHERE id = 'card-1'`);
};
const addStatement = (sqlite: DatabaseSync, closedOn: string, dueOn: string, cents: number) =>
  sqlite
    .prepare(
      `INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at) VALUES (?, 'user-1', 'card-1', ?, ?, ?, 1)`,
    )
    .run(closedOn, closedOn, dueOn, cents);
const addPayment = (sqlite: DatabaseSync, cents: number, at: string) =>
  sqlite
    .prepare(
      `INSERT INTO transfer (id, user_id, from_product_id, to_card_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, received_at, created_at) VALUES (?, 'user-1', 'product-1', 'card-1', ?, 'COP', ?, 'COP', ?, ?, 1)`,
    )
    .run(at, cents, cents, Date.parse(at), Date.parse(at));
const addIncome = (sqlite: DatabaseSync, id: string, frequency: string, nextOn: string) =>
  sqlite
    .prepare(
      `INSERT INTO expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at) VALUES (?, 'user-1', 'Salary', 200000, 'COP', ?, ?, 1, 1)`,
    )
    .run(id, frequency, nextOn);
const daysOf = (payments: { day: string; remaining: number | null }[]) =>
  payments.map(({ day, remaining }) => [day, remaining]);

test('a card payment shows on its day with what is left, and never as spent or due (#177)', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCycle(sqlite);
  addStatement(sqlite, '2026-09-30', '2026-10-20', 50_000);
  addPayment(sqlite, 20_000, '2026-10-05T15:00:00Z');

  const calendar = await getCalendar(createDb(d1), USER_ID, 'en', OCTOBER);
  assert.deepEqual(calendar.cardPayments, [
    {
      day: '2026-10-20',
      cardId: 'card-1',
      name: 'Visa',
      currency: 'COP',
      closedOn: '2026-09-30',
      dueOn: '2026-10-20',
      remaining: 300,
    },
  ]);
  assert.deepEqual(calendar.days, []);
  assert.deepEqual(calendar.due, []);

  addPayment(sqlite, 30_000, '2026-10-06T15:00:00Z');
  assert.deepEqual((await getCalendar(createDb(d1), USER_ID, 'en', OCTOBER)).cardPayments, []);
});

test('without its statement the payment day shows with no amount, apart from an earlier one unpaid (#177)', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCycle(sqlite);
  const read = async (range: { from: string; to: string }) =>
    daysOf((await getCalendar(createDb(d1), USER_ID, 'en', range)).cardPayments);
  assert.deepEqual(await read(OCTOBER), [['2026-10-20', null]]);

  addStatement(sqlite, '2026-08-30', '2026-09-20', 7_000);
  // Overdue: today in the month that holds today, its own day in September.
  assert.deepEqual(await read(OCTOBER), [
    ['2026-10-15', 70],
    ['2026-10-20', null],
  ]);
  assert.deepEqual(await read({ from: '2026-09-01', to: '2026-10-01' }), [['2026-09-20', 70]]);
});

test('an expected income shows on its dates that wait, and a late one once, today (#177, #247)', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  addIncome(sqlite, 'weekly', 'weekly', '2026-10-01');
  addIncome(sqlite, 'monthly', 'monthly', '2026-08-31');
  sqlite.exec(`UPDATE expected_income SET settled_on = '2026-10-10' WHERE id = 'weekly'`);

  const { incomes, days } = await getCalendar(createDb(d1), USER_ID, 'en', OCTOBER);
  assert.deepEqual(
    incomes.map(({ day, id, amount, expectedOn, late }) => [day, id, amount, expectedOn, late]),
    [
      ['2026-10-15', 'monthly', 2000, '2026-08-31', true],
      ['2026-10-15', 'weekly', 2000, '2026-10-15', false],
      ['2026-10-22', 'weekly', 2000, '2026-10-22', false],
      ['2026-10-29', 'weekly', 2000, '2026-10-29', false],
      ['2026-10-31', 'monthly', 2000, '2026-10-31', false],
    ],
  );
  assert.deepEqual(days, []);
  const september = await getCalendar(createDb(d1), USER_ID, 'en', { from: '2026-09-01', to: '2026-10-01' });
  // On its own day in a month before.
  assert.deepEqual(
    september.incomes.map(({ day, id, late }) => [day, id, late]),
    [['2026-09-30', 'monthly', true]],
  );
});

test('from tomorrow on, the calendar and the forecast move on the same days by the same money (#177)', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCycle(sqlite);
  addStatement(sqlite, '2026-09-30', '2026-10-20', 50_000);
  addIncome(sqlite, 'weekly', 'weekly', '2026-10-01');
  const db = createDb(d1);

  // The days the forecast covers: the 15th of October and the next 30.
  const calendar = await getCalendar(db, USER_ID, 'en', { from: '2026-10-15', to: '2026-11-15' });
  const planned = new Map<string, number>();
  const add = (day: string, amount: number) => planned.set(day, (planned.get(day) ?? 0) + amount);
  for (const income of calendar.incomes) if (income.day > '2026-10-15') add(income.day, income.amount);
  for (const payment of calendar.cardPayments) add(payment.day, -(payment.remaining ?? 0));

  const { days } = await getForecast(db, USER_ID);
  const moved = days.flatMap(({ day, balance }, index) => {
    const change = index === 0 ? 0 : balance - days[index - 1]!.balance;
    return change === 0 ? [] : [[day, change] as [string, number]];
  });
  assert.deepEqual(
    moved,
    [...planned].sort(([a], [b]) => a.localeCompare(b)),
  );
});
