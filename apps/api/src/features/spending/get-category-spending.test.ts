import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getCategorySpending } = await import('./get-category-spending.ts');

// Mid-November in Bogota (UTC-5): the default month is November.
const pinClock = () => mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-15T15:00:00Z') });
afterEach(() => mock.timers.reset());

const at = (iso: string) => Date.parse(iso);

test('the month on the user clock: its expenses, by category, with the month before beside them', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('rent', 'user-1', 'Rent', 'expense', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('savings-1', 'user-1', 'account-1', 'savings', 'Savings', 'COP', 1);
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Bo', 'bo@example.com', 1, 1, 1);
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, card_id, product_id, primary_amount_cents, category_id, occurred_at, created_at)
    VALUES
      ('first-local-instant', 'user-1', 'expense', 2000, 'COP', 'card-1', NULL, NULL, 'category-1', ${at('2026-11-01T05:00:00Z')}, 1),
      ('still-october', 'user-1', 'expense', 1500, 'COP', 'card-1', NULL, NULL, 'category-1', ${at('2026-11-01T04:59:59Z')}, 1),
      ('foreign-charge', 'user-1', 'expense', 100, 'USD', 'card-1', NULL, 4000, 'category-1', ${at('2026-11-10T12:00:00Z')}, 1),
      ('from-savings', 'user-1', 'expense', 9000, 'COP', NULL, 'savings-1', NULL, 'rent', ${at('2026-11-02T12:00:00Z')}, 1),
      ('income', 'user-1', 'income', 50000, 'COP', NULL, 'savings-1', NULL, 'rent', ${at('2026-11-03T12:00:00Z')}, 1),
      ('december', 'user-1', 'expense', 7000, 'COP', 'card-1', NULL, NULL, 'category-1', ${at('2026-12-01T05:00:00Z')}, 1),
      ('other-user', 'user-2', 'expense', 7000, 'COP', NULL, 'product-1', NULL, 'category-1', ${at('2026-11-05T12:00:00Z')}, 1);
  `);

  const spending = await getCategorySpending(createDb(d1), USER_ID, 'en', {});

  assert.deepEqual(spending, {
    month: '2026-11',
    previousMonth: '2026-10',
    currencies: [
      {
        currency: 'COP',
        total: 150,
        previousTotal: 15,
        categories: [
          { categoryId: 'rent', name: 'Rent', icon: null, color: null, amount: 90, previousAmount: 0 },
          { categoryId: 'category-1', name: 'Food', icon: null, color: null, amount: 60, previousAmount: 15 },
        ],
      },
    ],
  });
});

test('an excluded expense and an excluded spread purchase stay out of the month spending', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, card_id, category_id, installment_months, excluded, occurred_at, created_at)
    VALUES
      ('counted', 'user-1', 'expense', 2000, 'COP', 'card-1', 'category-1', NULL, 0, ${at('2026-11-10T12:00:00Z')}, 1),
      ('excluded', 'user-1', 'expense', 9000, 'COP', 'card-1', 'category-1', NULL, 1, ${at('2026-11-10T12:00:00Z')}, 1),
      ('excluded-spread', 'user-1', 'expense', 120000, 'COP', 'card-1', 'category-1', 12, 1, ${at('2026-10-10T12:00:00Z')}, 1);
  `);

  const spending = await getCategorySpending(createDb(d1), USER_ID, 'en', {});

  assert.equal(spending.currencies[0]?.total, 20);
  assert.deepEqual(spending.currencies[0]?.categories, [
    { categoryId: 'category-1', name: 'Food', icon: null, color: null, amount: 20, previousAmount: 0 },
  ]);
});

test('an explicit month reads that month, and a spread purchase weighs its share on it', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, card_id, category_id, installment_months, occurred_at, created_at)
    VALUES ('fridge', 'user-1', 'expense', 120000, 'COP', 'card-1', 'category-1', 12, ${at('2025-03-10T12:00:00Z')}, 1);
  `);

  const spending = await getCategorySpending(createDb(d1), USER_ID, 'en', { month: '2026-02' });

  assert.equal(spending.month, '2026-02');
  assert.deepEqual(spending.currencies[0]?.categories, [
    { categoryId: 'category-1', name: 'Food', icon: null, color: null, amount: 100, previousAmount: 100 },
  ]);
  assert.deepEqual((await getCategorySpending(createDb(d1), USER_ID, 'en', { month: '2026-03' })).currencies, []);
});
