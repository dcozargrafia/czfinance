import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getForecast } = await import('./get-forecast.ts');

// Mid-October in Bogota, as in get-forecast.test.ts.
const at = (iso: string) => Date.parse(iso);
afterEach(() => mock.timers.reset());

test('excluded expenses stay out of the pace while the starting balance still counts them', async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T15:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  // 10,000 COP in, then 2,000 out in each of four weeks, every one marked as not counted.
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, installment_months, excluded, occurred_at, created_at) VALUES
      ('income-1', 'user-1', 'income', 1000000, 'COP', 'product-1', 'category-1', NULL, 0, ${at('2026-09-19T12:00:00Z')}, 1),
      ('excluded-1', 'user-1', 'expense', 200000, 'COP', 'product-1', 'category-1', NULL, 1, ${at('2026-09-20T12:00:00Z')}, 1),
      ('excluded-2', 'user-1', 'expense', 200000, 'COP', 'product-1', 'category-1', NULL, 1, ${at('2026-09-27T12:00:00Z')}, 1),
      ('excluded-3', 'user-1', 'expense', 200000, 'COP', 'product-1', 'category-1', NULL, 1, ${at('2026-10-04T12:00:00Z')}, 1),
      ('excluded-spread', 'user-1', 'expense', 200000, 'COP', 'product-1', 'category-1', 6, 1, ${at('2026-10-11T12:00:00Z')}, 1);
  `);

  const result = await getForecast(createDb(d1), USER_ID);

  assert.equal(result.days[0]?.balance, 2_000);
  assert.equal(result.dailyPace, 0);
});
