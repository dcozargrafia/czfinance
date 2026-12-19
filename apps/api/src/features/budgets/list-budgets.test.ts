import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { listBudgets } = await import('./list-budgets.ts');

// Mid-October in Bogota: the budget reads the month of this instant, so the fixtures stay in October.
const pinClock = () => mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T15:00:00Z') });
afterEach(() => mock.timers.reset());

test('no budget means no expense reads', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const prepare = mock.method(d1, 'prepare');

  assert.deepEqual(await listBudgets(createDb(d1), USER_ID), []);
  assert.ok(prepare.mock.calls.every(({ arguments: [sql] }) => !sql.includes('"transaction"')));
});

test('ordinary expenses use the budget category, effective currency, and local month', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO budget (id, user_id, category_id, amount_cents, currency, created_at)
    VALUES ('budget-1', 'user-1', 'category-1', 100000, 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at)
    VALUES ('unbudgeted', 'user-1', 'Other', 'expense', 1);
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, card_id, primary_amount_cents, category_id, occurred_at, created_at)
    VALUES
      ('foreign', 'user-1', 'expense', 100, 'USD', 'card-1', 4000, 'category-1', ${Date.parse('2026-10-01T05:00:00Z')}, 1),
      ('domestic', 'user-1', 'expense', 2000, 'COP', 'card-1', NULL, 'category-1', ${Date.parse('2026-11-01T04:59:59Z')}, 1),
      ('wrong-currency', 'user-1', 'expense', 10000, 'USD', 'card-1', NULL, 'category-1', ${Date.parse('2026-10-15T12:00:00Z')}, 1),
      ('wrong-category', 'user-1', 'expense', 10000, 'COP', 'card-1', NULL, 'unbudgeted', ${Date.parse('2026-10-15T12:00:00Z')}, 1),
      ('next-month', 'user-1', 'expense', 10000, 'COP', 'card-1', NULL, 'category-1', ${Date.parse('2026-11-01T05:00:00Z')}, 1);
  `);
  const prepare = mock.method(d1, 'prepare');

  const [view] = await listBudgets(createDb(d1), USER_ID);
  assert.equal(view?.spent, 60);
  const expenseQueries = prepare.mock.calls
    .map(({ arguments: [sql] }) => sql)
    .filter((sql) => sql.includes('"transaction"'));
  assert.equal(expenseQueries.length, 2);
  assert.ok(expenseQueries.some((sql) => /sum\(.*inner join "budget"/.test(sql)));
  assert.ok(expenseQueries.some((sql) => /installment_months" is not null.*occurred_at" >=/.test(sql)));
});

/**
 * A 600,000 purchase over six months weighs 100,000 on every month it spans. The query has to keep
 * the spread expense after its own month has passed (the installment clause) and charge only that
 * month's share: dropping either one moves the number the budget reports.
 */
test('an excluded expense and an excluded spread purchase do not spend the budget', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO budget (id, user_id, category_id, amount_cents, currency, created_at)
    VALUES ('budget-1', 'user-1', 'category-1', 100000000, 'COP', 1);
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, card_id, category_id, installment_months, excluded, occurred_at, created_at)
    VALUES
      ('counted', 'user-1', 'expense', 2000, 'COP', 'card-1', 'category-1', NULL, 0, ${Date.parse('2026-10-10T12:00:00Z')}, 1),
      ('excluded', 'user-1', 'expense', 9000, 'COP', 'card-1', 'category-1', NULL, 1, ${Date.parse('2026-10-10T12:00:00Z')}, 1),
      ('excluded-spread', 'user-1', 'expense', 600000, 'COP', 'card-1', 'category-1', 6, 1, ${Date.parse('2026-10-10T12:00:00Z')}, 1);
  `);

  const [view] = await listBudgets(createDb(d1), USER_ID);

  assert.equal(view?.spent, 20);
});

test('a spread purchase weighs its share on every month it spans', async () => {
  pinClock();
  const today = '2026-10-15';
  const [year, month] = today.split('-').map(Number) as [number, number];
  // The six months the purchase spans, the current one last.
  for (let back = 5; back >= 0; back--) {
    const { sqlite, d1 } = openTestDb();
    seedCardUser(sqlite);
    sqlite
      .prepare(
        `INSERT INTO budget (id, user_id, category_id, amount_cents, currency, created_at) VALUES ('budget-1', ?, 'category-1', 20000000, 'COP', 1)`,
      )
      .run(USER_ID);
    // 60,000,000 cents over six months: 10,000,000 cents a month, against a 20,000,000 limit.
    const startedOn = new Date(Date.UTC(year, month - 1 - back, 10, 15));
    sqlite
      .prepare(
        `INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, card_id, category_id, installment_months, occurred_at, created_at) VALUES ('spread', ?, 'expense', 60000000, 'COP', 'card-1', 'category-1', 6, ?, 1)`,
      )
      .run(USER_ID, startedOn.getTime());

    const [view] = await listBudgets(createDb(d1), USER_ID);
    assert.ok(view);
    assert.equal(view.spent, 100_000, `the share of ${startedOn.toISOString().slice(0, 7)}`);
    assert.equal(view.ratio, 0.5);
  }
});

test('every budget reports the same limit, spent, left, ratio and close for a mixed month', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const at = (iso: string) => Date.parse(iso);
  sqlite.exec(`
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-2', 'user-1', 'Fun', 'expense', 1);
    INSERT INTO budget (id, user_id, category_id, amount_cents, currency, created_at)
    VALUES ('budget-1', 'user-1', 'category-1', 100000, 'COP', 1), ('budget-2', 'user-1', 'category-2', 50000, 'COP', 1);
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, card_id, category_id, installment_months, excluded, occurred_at, created_at)
    VALUES
      ('ordinary', 'user-1', 'expense', 30000, 'COP', 'card-1', 'category-1', NULL, 0, ${at('2026-10-05T12:00:00Z')}, 1),
      ('excluded', 'user-1', 'expense', 9000, 'COP', 'card-1', 'category-1', NULL, 1, ${at('2026-10-06T12:00:00Z')}, 1),
      ('spread', 'user-1', 'expense', 60000, 'COP', 'card-1', 'category-1', 6, 0, ${at('2026-08-20T12:00:00Z')}, 1),
      ('income', 'user-1', 'income', 70000, 'COP', 'card-1', 'category-2', NULL, 0, ${at('2026-10-07T12:00:00Z')}, 1),
      ('over', 'user-1', 'expense', 55000, 'COP', 'card-1', 'category-2', NULL, 0, ${at('2026-10-08T12:00:00Z')}, 1),
      ('last-month', 'user-1', 'expense', 40000, 'COP', 'card-1', 'category-2', NULL, 0, ${at('2026-09-20T12:00:00Z')}, 1);
  `);

  const views = await listBudgets(createDb(d1), USER_ID);

  assert.deepEqual(
    views.sort((a, b) => a.id.localeCompare(b.id)),
    [
      {
        id: 'budget-1',
        categoryId: 'category-1',
        currency: 'COP',
        limit: 1000,
        spent: 400,
        left: 600,
        ratio: 0.4,
        close: false,
      },
      {
        id: 'budget-2',
        categoryId: 'category-2',
        currency: 'COP',
        limit: 500,
        spent: 550,
        left: -50,
        ratio: 1.1,
        close: true,
      },
    ],
  );
});
