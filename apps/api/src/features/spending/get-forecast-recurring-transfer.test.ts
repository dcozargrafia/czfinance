import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getForecast } = await import('./get-forecast.ts');

// Mid-October in Bogota: the forecast runs from the 15th to the end of the month.
const pinClock = () => mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T15:00:00Z') });
afterEach(() => mock.timers.reset());

// The 10,000 COP the user holds on the 15th: an income of it, booked on the 2nd.
const seedBalance = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at) VALUES ('income-1', 'user-1', 'income', 1000000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-10-02T12:00:00Z')}, 1);
  `);

// Another 5,000 COP in the savings product: in patrimonio, so on the line the forecast draws.
const seedSavings = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at) VALUES ('income-savings', 'user-1', 'income', 500000, 'COP', 'savings-1', 'category-1', ${Date.parse('2026-10-02T12:00:00Z')}, 1);
  `);

const balancesOf = (result: Awaited<ReturnType<typeof getForecast>>) => result.days.map((point) => point.balance);

/** A set-aside product and one to spend from, next to the checking product the seed already has. */
const seedDestinations = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES
      ('savings-1', 'user-1', 'account-1', 'savings', 'Savings', 'COP', 1),
      ('spending-1', 'user-1', 'account-1', 'checking', 'Other', 'COP', 1);
  `);

// A monthly pending transfer of 2,000 COP between two of the user's products, due on the given date.
const seedTransfer = (sqlite: DatabaseSync, fromProductId: string, toProductId: string, nextDueOn: string) =>
  sqlite.exec(`
    INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('transfer-1', 'user-1', 'Savings', 200000, 'COP', '${fromProductId}', '${toProductId}', 'monthly', '2026-09-20', '${nextDueOn}', 1, 1);
  `);

test('a pending transfer toward a set-aside product never moves the projected line', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  seedDestinations(sqlite);
  seedSavings(sqlite);
  // 2,000 COP change product on the 20th: the money never leaves the accounts, so the line holds
  // 10,000 in checking plus 5,000 in savings on every day.
  seedTransfer(sqlite, 'product-1', 'savings-1', '2026-10-20');

  const result = await getForecast(createDb(d1), USER_ID);

  assert.deepEqual(balancesOf(result), Array(17).fill(15_000));
});

test('a pending transfer out of a set-aside product never moves the projected line either', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  seedDestinations(sqlite);
  seedSavings(sqlite);
  // The mirror: 2,000 COP come back to checking on the 20th, and the accounts still hold the same.
  seedTransfer(sqlite, 'savings-1', 'product-1', '2026-10-20');

  const result = await getForecast(createDb(d1), USER_ID);

  assert.deepEqual(balancesOf(result), Array(17).fill(15_000));
});

test('a pending transfer between two products to spend from never moves the line', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedBalance(sqlite);
  seedDestinations(sqlite);
  seedTransfer(sqlite, 'product-1', 'spending-1', '2026-10-20');

  const result = await getForecast(createDb(d1), USER_ID);

  assert.deepEqual(balancesOf(result), Array(17).fill(10_000));
});
