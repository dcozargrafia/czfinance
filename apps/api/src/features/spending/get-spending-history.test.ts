import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { DatabaseSync } from 'node:sqlite';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, TIMEZONE, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getSpendingHistory } = await import('./get-spending-history.ts');
const { monthExpenseRows } = await import('./get-category-spending.ts');

type Seed = { cents: number; at: string; excluded?: number; type?: string; installments?: number; user?: string };

function seedMovement(sqlite: DatabaseSync, seed: Seed) {
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, excluded, installment_months, occurred_at) VALUES (?, ?, ?, ?, 'COP', 'product-1', 'category-1', 'Lunch', ?, ?, ?)`,
    )
    .run(
      crypto.randomUUID(),
      seed.user ?? USER_ID,
      seed.type ?? 'expense',
      seed.cents,
      seed.excluded ?? 0,
      seed.installments ?? null,
      Date.parse(seed.at),
    );
}

const seeded = (movements: Seed[]) => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('other', 'Leo', 'leo@example.com', 1, 1, 1)`,
    )
    .run();
  for (const movement of movements) seedMovement(sqlite, movement);
  return { sqlite, db: createDb(d1) };
};

/** Runs at noon of December 24, 2026 in Bogotá. */
async function onDecember24<T>(run: () => Promise<T>): Promise<T> {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-24T17:00:00Z') });
  try {
    return await run();
  } finally {
    mock.timers.reset();
  }
}

test('the months are the user’s own, and excluded, income and foreign rows never count (#142)', async () => {
  const { db } = seeded([
    { cents: 10_000, at: '2026-12-10T17:00:00Z' },
    // November 30, 21:00 in Bogotá, already December in UTC.
    { cents: 6_000, at: '2026-12-01T02:00:00Z' },
    { cents: 3_000, at: '2026-10-10T17:00:00Z' },
    { cents: 99_000, at: '2026-11-10T17:00:00Z', excluded: 1 },
    { cents: 99_000, at: '2026-11-10T17:00:00Z', type: 'income' },
    { cents: 99_000, at: '2025-01-10T17:00:00Z', user: 'other' },
  ]);

  const history = await onDecember24(() => getSpendingHistory(db, USER_ID, 'en', { months: 3 }));

  assert.equal(history.month, '2026-12');
  assert.deepEqual(history.earlierMonths, ['2026-11', '2026-10'], 'September is before the first expense');
  assert.deepEqual(history.currencies, [
    {
      currency: 'COP',
      total: { amount: 100, average: 45, earlierAmounts: [60, 30] },
      categories: [
        {
          categoryId: 'category-1',
          name: 'Food',
          icon: null,
          color: null,
          amount: 100,
          average: 45,
          earlierAmounts: [60, 30],
        },
      ],
    },
  ]);
});

test('a first expense older than the period makes its empty months count as zero (#142)', async () => {
  const { db } = seeded([
    { cents: 5_000, at: '2020-01-10T17:00:00Z' },
    { cents: 9_000, at: '2026-11-10T17:00:00Z' },
  ]);

  const history = await onDecember24(() => getSpendingHistory(db, USER_ID, 'en', { months: 3 }));

  assert.deepEqual(history.currencies[0]?.total, { amount: 0, average: 30, earlierAmounts: [90, 0, 0] });
});

test('a purchase spread over 24 months still weighs on the oldest month of a year (#142)', async () => {
  // Bought in January 2024, its last share is December 2025: the oldest of the twelve months.
  const { db } = seeded([{ cents: 24_000, at: '2024-01-10T17:00:00Z', installments: 24 }]);

  const history = await onDecember24(() => getSpendingHistory(db, USER_ID, 'en', { months: 12 }));

  assert.deepEqual(history.currencies[0]?.total.earlierAmounts, [...Array<number>(11).fill(0), 10]);
});

test('a user with no expenses has no months and no currencies (#142)', async () => {
  const { db } = seeded([]);
  const history = await onDecember24(() => getSpendingHistory(db, USER_ID, 'en', { months: 12 }));
  assert.deepEqual(history, { month: '2026-12', earlierMonths: [], currencies: [] });
});

test('the expenses are read through a bounded range of the user’s index, not the whole history (#142)', () => {
  const { sqlite, db } = seeded([]);
  const { sql, params } = monthExpenseRows(db, USER_ID, TIMEZONE, '2026-12', 12).toSQL();
  const plan = sqlite
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...(params as string[]))
    .map((row) => String(row.detail));

  assert.match(plan[0]!, /transaction_user_occurred_idx \(user_id=\? AND occurred_at>\? AND occurred_at<\?\)/);
});
