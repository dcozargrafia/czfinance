import assert from 'node:assert/strict';
import { test } from 'node:test';
import './ts-imports.ts';
import { openTestDb } from './fake-d1.ts';
import { seedCardUser, USER_ID } from './seed.ts';

const { createDb } = await import('../db.ts');
const { firstTransactionDay } = await import('../features/transactions/first-transaction-day.ts');

/** Ana is in Bogota, five hours behind UTC. */
function seed() {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Bea', 'bea@example.com', 1, 1, 1);
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-b', 'user-2', 'Bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('account-b', 'user-2', 'bank-b', 'Checking', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES ('product-b', 'user-2', 'account-b', 'checking', 'Card', 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-b', 'user-2', 'Food', 'expense', 1);
  `);
  const add = (id: string, userId: string, product: string, category: string, at: string) =>
    sqlite
      .prepare(
        `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at, created_at)
         VALUES (?, ?, 'expense', 100, 'COP', ?, ?, 'x', ?, 1)`,
      )
      .run(id, userId, product, category, Date.parse(at));
  return { sqlite, d1, db: createDb(d1), add };
}

test('gives the oldest day in the timezone of the user, and never the one of someone else', async () => {
  const { db, add } = seed();
  add('a-new', USER_ID, 'product-1', 'category-1', '2026-10-02T12:00:00Z');
  add('a-old', USER_ID, 'product-1', 'category-1', '2025-11-01T03:00:00Z');
  add('b-old', 'user-2', 'product-b', 'category-b', '2020-01-01T12:00:00Z');
  assert.deepEqual(await firstTransactionDay(db, USER_ID), { day: '2025-10-31' });
});

test('gives no day to a user with no movements', async () => {
  const { db, add } = seed();
  add('b-old', 'user-2', 'product-b', 'category-b', '2020-01-01T12:00:00Z');
  assert.deepEqual(await firstTransactionDay(db, USER_ID), { day: null });
});

test('reads one row through the index of the user and the date', () => {
  const { sqlite } = seed();
  const plan = sqlite
    .prepare(`EXPLAIN QUERY PLAN SELECT occurred_at FROM "transaction" WHERE user_id = ? ORDER BY occurred_at LIMIT 1`)
    .all(USER_ID)
    .map((step) => String(step.detail));
  assert.equal(plan.length, 1);
  assert.match(plan[0]!, /SEARCH .*transaction_user_occurred_idx/);
});
