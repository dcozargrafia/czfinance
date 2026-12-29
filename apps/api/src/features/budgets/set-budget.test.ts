import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { setBudget } = await import('./set-budget.ts');

/** Food has a 400 EUR budget that already announced both thresholds; the user's currency is COP. */
function setup(t: TestContext, { currencies = ['COP', 'EUR'] } = {}) {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  for (const code of currencies) {
    sqlite.prepare('INSERT INTO user_currency (user_id, code, created_at) VALUES (?, ?, 1)').run(USER_ID, code);
  }
  sqlite.exec(`
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-2', 'user-1', 'Fun', 'expense', 1);
    INSERT INTO budget (id, user_id, category_id, amount_cents, currency, notified_80_for, notified_100_for, created_at)
    VALUES ('budget-1', 'user-1', 'category-1', 40000, 'EUR', '2026-10', '2026-10', 1);
  `);
  const stored = () => ({
    ...sqlite
      .prepare(
        `SELECT amount_cents AS cents, currency, notified_80_for AS close, notified_100_for AS over FROM budget WHERE id = 'budget-1'`,
      )
      .get(),
  });
  return { db: createDb(d1), stored };
}

test('a new amount keeps the currency of the budget and lets its alerts fire again (#187)', async (t) => {
  const { db, stored } = setup(t);
  const saved = await setBudget(db, USER_ID, { categoryId: 'category-1', amount: 500 });
  assert.deepEqual(saved, { id: 'budget-1', categoryId: 'category-1', currency: 'EUR', limit: 500 });
  assert.deepEqual(stored(), { cents: 50000, currency: 'EUR', close: null, over: null });
});

test('the same amount saved again resets no alert (#187)', async (t) => {
  const { db, stored } = setup(t);
  await setBudget(db, USER_ID, { categoryId: 'category-1', amount: 400 });
  assert.deepEqual(stored(), { cents: 40000, currency: 'EUR', close: '2026-10', over: '2026-10' });
});

test('the same amount in another currency is another budget, so its alerts start over (#187)', async (t) => {
  const { db, stored } = setup(t);
  await setBudget(db, USER_ID, { categoryId: 'category-1', amount: 400, currency: 'COP' });
  assert.deepEqual(stored(), { cents: 40000, currency: 'COP', close: null, over: null });
});

test('a budget whose currency was turned off can still change its amount, but none starts in it (#187)', async (t) => {
  const { db, stored } = setup(t, { currencies: ['COP'] });
  await setBudget(db, USER_ID, { categoryId: 'category-1', amount: 500 });
  assert.equal(stored().cents, 50000);
  await assert.rejects(setBudget(db, USER_ID, { categoryId: 'category-2', amount: 10, currency: 'EUR' }), {
    code: 'currency_not_enabled',
  });
});

test('the first budget of a category takes the primary currency', async (t) => {
  const { db } = setup(t);
  assert.equal((await setBudget(db, USER_ID, { categoryId: 'category-2', amount: 10 })).currency, 'COP');
});
