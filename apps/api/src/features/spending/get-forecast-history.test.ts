import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getForecast } = await import('./get-forecast.ts');

// The month so far (`history`), mid-October in Bogota as in get-forecast.test.ts.
const pinClock = () => mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T15:00:00Z') });
afterEach(() => mock.timers.reset());

// The 10,000 COP the user holds on the 15th: an income of it, booked on the 2nd.
const seedBalance = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at) VALUES ('income-1', 'user-1', 'income', 1000000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-10-02T12:00:00Z')}, 1);
  `);

test('the month so far is what the accounts held at the end of each day, ending with today', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  // A card charge never moves the accounts, so it is not in the history.
  sqlite.exec(
    `INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, card_id, category_id, occurred_at, created_at) VALUES ('food-1', 'user-1', 'expense', 300000, 'COP', 'card-1', 'category-1', ${Date.parse('2026-10-05T12:00:00Z')}, 1);`,
  );
  // Late on the 9th in Bogota (UTC-5), early on the 10th in UTC: it belongs to the 9th.
  sqlite.exec(
    `INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at) VALUES ('rent-paid', 'user-1', 'expense', 400000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-10-10T03:00:00Z')}, 1);`,
  );

  const result = await getForecast(createDb(d1), USER_ID);

  assert.equal(result.history.length, 15);
  assert.deepEqual(result.history[0], { day: '2026-10-01', balance: 0 });
  assert.deepEqual(result.history[1], { day: '2026-10-02', balance: 10_000 });
  assert.deepEqual(result.history[7], { day: '2026-10-08', balance: 10_000 });
  assert.deepEqual(result.history[8], { day: '2026-10-09', balance: 6_000 });
  // Today's point is where the projection starts.
  assert.deepEqual(result.history.at(-1), { day: '2026-10-15', balance: 6_000 });
  assert.equal(result.days[0]?.balance, 6_000);
});

test('a correction recorded this month counts from the first day, so a backdated import draws no step', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  // A movement imported from a 2025 statement, and the correction that brings the account back to
  // the 10,000 it really holds.
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at) VALUES ('old-1', 'user-1', 'income', 300000000, 'COP', 'product-1', 'category-1', ${Date.parse('2025-06-10T12:00:00Z')}, 1);
    INSERT INTO balance_adjustment (id, user_id, product_id, currency, observed_balance_cents, delta_cents, adjusted_at, created_at) VALUES ('fix-1', 'user-1', 'product-1', 'COP', 1000000, -300000000, ${Date.parse('2026-10-14T12:00:00Z')}, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  // The 10,000 income of the 2nd, and no step on the 14th.
  assert.deepEqual(
    result.history.map((point) => point.balance),
    [0, ...Array(14).fill(10_000)],
  );
});

test('a correction from an earlier month is part of the balance the month starts with', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  sqlite.exec(`
    INSERT INTO balance_adjustment (id, user_id, product_id, currency, observed_balance_cents, delta_cents, adjusted_at, created_at) VALUES ('fix-1', 'user-1', 'product-1', 'COP', 500000, 500000, ${Date.parse('2026-09-20T12:00:00Z')}, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  // The correction is in every day, and the 10,000 income of the 2nd comes on top of it.
  assert.deepEqual(
    result.history.map((point) => point.balance),
    [5_000, ...Array(14).fill(15_000)],
  );
});

test('a real movement still moves the line on its own day, with a correction in the month', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at) VALUES ('spend-1', 'user-1', 'expense', 400000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-10-05T12:00:00Z')}, 1);
    INSERT INTO balance_adjustment (id, user_id, product_id, currency, observed_balance_cents, delta_cents, adjusted_at, created_at) VALUES ('fix-1', 'user-1', 'product-1', 'COP', 700000, 100000, ${Date.parse('2026-10-10T12:00:00Z')}, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  // The correction counts from the 1st, the 10,000 income from the 2nd, and the 4,000 leaves on the 5th.
  assert.deepEqual(
    result.history.map((point) => point.balance),
    [1_000, 11_000, 11_000, 11_000, ...Array(11).fill(7_000)],
  );
});
