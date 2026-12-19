import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getSafeToSpend } = await import('./get-safe-to-spend.ts');

// Mid-October in Bogotá: the period runs to the 31st, seventeen days including today.
const pinClock = () => mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T15:00:00Z') });
afterEach(() => mock.timers.reset());

/** 10,000 COP held in the checking product since the 2nd: all the user has to spend. */
const seedMoney = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at)
    VALUES ('income-1', 'user-1', 'income', 1000000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-10-02T12:00:00Z')}, 1);
  `);

/** The products a transfer can land in: two set aside by type, one to spend from, and a pocket in each. */
const seedDestinations = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, parent_product_id, created_at) VALUES
      ('savings-1', 'user-1', 'account-1', 'savings', 'Savings', 'COP', NULL, 1),
      ('investment-1', 'user-1', 'account-1', 'investment', 'Fund', 'COP', NULL, 1),
      ('spending-1', 'user-1', 'account-1', 'checking', 'Other', 'COP', NULL, 1),
      ('savings-pocket', 'user-1', 'account-1', 'pocket', 'Trip', 'COP', 'savings-1', 1),
      ('spending-pocket', 'user-1', 'account-1', 'pocket', 'Daily', 'COP', 'spending-1', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet-1', 'user-1', 'Cash', 'COP', 1);
  `);

type TransferSeed = {
  id: string;
  cents: number;
  nextDueOn: string;
  /** The origin product; the checking product when the seed names none. */
  fromProductId?: string;
  toProductId?: string | null;
  toCashWalletId?: string | null;
  active?: number;
  currency?: string;
};

/** A monthly pending transfer from the origin the seed names to its destination. */
const seedTransfer = (
  sqlite: DatabaseSync,
  {
    id,
    cents,
    nextDueOn,
    fromProductId = 'product-1',
    toProductId = null,
    toCashWalletId = null,
    active = 1,
    currency = 'COP',
  }: TransferSeed,
) =>
  sqlite
    .prepare(
      `INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, to_cash_wallet_id, frequency, starts_on, next_due_on, active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'monthly', '2026-09-20', ?, ?, 1)`,
    )
    .run(id, USER_ID, id, cents, currency, fromProductId, toProductId, toCashWalletId, nextDueOn, active);

test('a pending transfer into a set-aside product lowers what is available to spend', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedMoney(sqlite);
  seedDestinations(sqlite);
  const db = createDb(d1);
  const before = await getSafeToSpend(db, USER_ID);
  assert.equal(before.free, 10_000);

  // 2,000 COP of the 10,000 leave for savings on the 20th: 8,000 over the seventeen days left.
  seedTransfer(sqlite, { id: 'to-savings', cents: 200_000, nextDueOn: '2026-10-20', toProductId: 'savings-1' });
  const savings = await getSafeToSpend(db, USER_ID);

  // A fund is set aside by its type too, and adds its own 3,000 to the 2,000 already held back.
  seedTransfer(sqlite, { id: 'to-investment', cents: 300_000, nextDueOn: '2026-10-25', toProductId: 'investment-1' });
  const both = await getSafeToSpend(db, USER_ID);

  assert.deepEqual(
    { free: savings.free, daily: savings.daily, allowed: savings.allowed },
    { free: 8_000, daily: 470.58, allowed: 470.58 },
  );
  // The bills line keeps holding only the bills: the transfer is its own subtracted term.
  assert.equal(savings.pendingBills, 0);
  assert.equal(both.free, 5_000);
  assert.equal(both.daily, 294.11);
});

test('a pending transfer into a product that is not set aside changes nothing', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedMoney(sqlite);
  seedDestinations(sqlite);
  const db = createDb(d1);
  const before = await getSafeToSpend(db, USER_ID);

  // The money moves between two products the user can spend from: neither total changes.
  seedTransfer(sqlite, { id: 'to-spending', cents: 200_000, nextDueOn: '2026-10-20', toProductId: 'spending-1' });

  assert.deepEqual(await getSafeToSpend(db, USER_ID), before);
});

test('a pocket is set aside only when the product it lives in is', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedMoney(sqlite);
  seedDestinations(sqlite);
  const db = createDb(d1);
  const before = await getSafeToSpend(db, USER_ID);

  seedTransfer(sqlite, {
    id: 'to-savings-pocket',
    cents: 200_000,
    nextDueOn: '2026-10-20',
    toProductId: 'savings-pocket',
  });
  const underSavings = await getSafeToSpend(db, USER_ID);

  seedTransfer(sqlite, {
    id: 'to-spending-pocket',
    cents: 300_000,
    nextDueOn: '2026-10-20',
    toProductId: 'spending-pocket',
  });
  const withBothPockets = await getSafeToSpend(db, USER_ID);

  assert.equal(underSavings.free, before.free - 2_000);
  assert.deepEqual(withBothPockets, underSavings);
});

test('a pending transfer out of a set-aside product adds to what is available', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedMoney(sqlite);
  seedDestinations(sqlite);
  // 5,000 COP held in savings since the 2nd: set aside, so never part of what is available.
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at)
    VALUES ('income-savings', 'user-1', 'income', 500000, 'COP', 'savings-1', 'category-1', ${Date.parse('2026-10-02T12:00:00Z')}, 1);
  `);
  const db = createDb(d1);
  const before = await getSafeToSpend(db, USER_ID);

  // 2,000 COP come back to checking on the 20th: disponible grows by that much when they arrive.
  seedTransfer(sqlite, {
    id: 'from-savings',
    cents: 200_000,
    nextDueOn: '2026-10-20',
    fromProductId: 'savings-1',
    toProductId: 'product-1',
  });
  const arrived = await getSafeToSpend(db, USER_ID);

  // One between two set-aside products leaves disponible as it is.
  seedTransfer(sqlite, {
    id: 'savings-to-fund',
    cents: 300_000,
    nextDueOn: '2026-10-20',
    fromProductId: 'savings-1',
    toProductId: 'investment-1',
  });
  const bothSetAside = await getSafeToSpend(db, USER_ID);

  // One that arrives after the period ends waits for its own period.
  seedTransfer(sqlite, {
    id: 'next-period-out',
    cents: 400_000,
    nextDueOn: '2026-11-05',
    fromProductId: 'savings-1',
    toProductId: 'product-1',
  });
  const later = await getSafeToSpend(db, USER_ID);

  assert.equal(before.available, 10_000);
  assert.equal(before.setAside, 5_000);
  assert.deepEqual(
    { free: arrived.free, daily: arrived.daily, allowed: arrived.allowed },
    { free: 12_000, daily: 705.88, allowed: 705.88 },
  );
  assert.deepEqual(bothSetAside, arrived);
  assert.deepEqual(later, arrived);
});

test('a cash-wallet destination is never set aside', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedMoney(sqlite);
  seedDestinations(sqlite);
  const db = createDb(d1);
  const before = await getSafeToSpend(db, USER_ID);

  // Cash has no product type, so it is money the user can still spend.
  seedTransfer(sqlite, { id: 'to-wallet', cents: 200_000, nextDueOn: '2026-10-20', toCashWalletId: 'wallet-1' });

  assert.deepEqual(await getSafeToSpend(db, USER_ID), before);
});

test('only an active transfer in the primary currency, due before the period ends, lowers it, and an overdue one still counts', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedMoney(sqlite);
  seedDestinations(sqlite);
  const db = createDb(d1);
  const before = await getSafeToSpend(db, USER_ID);

  // Due on the 5th and still waiting to be confirmed, like an overdue bill; the others are out.
  seedTransfer(sqlite, { id: 'overdue', cents: 100_000, nextDueOn: '2026-10-05', toProductId: 'savings-1' });
  seedTransfer(sqlite, {
    id: 'inactive',
    cents: 900_000,
    nextDueOn: '2026-10-20',
    toProductId: 'savings-1',
    active: 0,
  });
  seedTransfer(sqlite, {
    id: 'other-currency',
    cents: 900_000,
    nextDueOn: '2026-10-20',
    toProductId: 'savings-1',
    currency: 'USD',
  });
  seedTransfer(sqlite, { id: 'next-period', cents: 900_000, nextDueOn: '2026-11-05', toProductId: 'savings-1' });
  const result = await getSafeToSpend(db, USER_ID);

  assert.equal(result.free, before.free - 1_000);
  assert.equal(result.daily, 529.41);
});
