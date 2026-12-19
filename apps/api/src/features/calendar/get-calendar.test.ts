import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getCalendar } = await import('./get-calendar.ts');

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
