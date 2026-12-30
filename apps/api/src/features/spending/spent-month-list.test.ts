// What a month spent in a category and the movements that open from that amount are two reads: these
// tests hold them to the same rows and the same money.
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { mock, test, type TestContext } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getSpendingHistory } = await import('./get-spending-history.ts');
const { getCategorySpending } = await import('./get-category-spending.ts');
const { listTransactionsPage, listTransactionsPageInput } = await import('../transactions/list-transactions.ts');

type Row = {
  id: string;
  cents: number;
  at: string;
  months?: number;
  currency?: string;
  primaryCents?: number;
  excluded?: boolean;
  category?: string;
  product?: string;
  user?: string;
  type?: string;
};

function insert(sqlite: DatabaseSync, rows: Row[]) {
  const statement = sqlite.prepare(`
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, primary_amount_cents, card_id, product_id, category_id, installment_months, excluded, occurred_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`);
  for (const row of rows) {
    statement.run(
      row.id,
      row.user ?? USER_ID,
      row.type ?? 'expense',
      row.cents,
      row.currency ?? 'COP',
      row.primaryCents ?? null,
      row.product ? null : 'card-1',
      row.product ?? null,
      row.category ?? 'category-1',
      row.months ?? null,
      row.excluded ? 1 : 0,
      Date.parse(row.at),
    );
  }
}

/** Mid-December 2026 in Bogota (UTC-5), with every case that moves a month's amount. */
function december(t: TestContext) {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-15T15:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  t.after(() => {
    mock.timers.reset();
    sqlite.close();
  });
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Bo', 'bo@example.com', 1, 1, 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('rent', 'user-1', 'Rent', 'expense', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES ('usd', 'user-1', 'account-1', 'savings', 'Dollars', 'USD', 1);
  `);
  insert(sqlite, [
    { id: 'october-in-6', cents: 10_000, at: '2026-10-20T15:00:00Z', months: 6 },
    { id: 'july-in-6-last', cents: 6_000, at: '2026-07-20T15:00:00Z', months: 6 },
    { id: 'june-in-6-over', cents: 6_000, at: '2026-06-20T15:00:00Z', months: 6 },
    { id: 'december-in-3-first', cents: 10_000, at: '2026-12-02T15:00:00Z', months: 3 },
    { id: 'longest', cents: 24_000, at: '2025-01-10T15:00:00Z', months: 24 },
    { id: 'too-small-for-december', cents: 5, at: '2026-10-21T15:00:00Z', months: 6 },
    { id: 'plain', cents: 1_234, at: '2026-12-10T15:00:00Z' },
    { id: 'later-this-month', cents: 700, at: '2026-12-28T15:00:00Z' },
    { id: 'first-instant', cents: 11, at: '2026-12-01T05:00:00Z' },
    { id: 'still-november', cents: 13, at: '2026-12-01T04:59:59Z' },
    { id: 'last-instant', cents: 17, at: '2027-01-01T04:59:59Z' },
    { id: 'january', cents: 19, at: '2027-01-01T05:00:00Z' },
    { id: 'still-october-in-2', cents: 200, at: '2026-11-01T04:59:59Z', months: 2 },
    { id: 'excluded', cents: 9_000, at: '2026-12-10T15:00:00Z', excluded: true },
    { id: 'excluded-in-6', cents: 9_000, at: '2026-10-10T15:00:00Z', months: 6, excluded: true },
    { id: 'charged-in-usd', cents: 100, currency: 'USD', primaryCents: 40_003, at: '2026-11-10T15:00:00Z', months: 4 },
    { id: 'charged-in-usd-now', cents: 100, currency: 'USD', primaryCents: 4_100, at: '2026-12-10T15:00:00Z' },
    { id: 'paid-in-usd', cents: 900, currency: 'USD', product: 'usd', at: '2026-12-11T15:00:00Z' },
    { id: 'paid-in-usd-in-3', cents: 1_000, currency: 'USD', product: 'usd', at: '2026-11-11T15:00:00Z', months: 3 },
    { id: 'income', cents: 5_000, type: 'income', product: 'product-1', at: '2026-12-10T15:00:00Z' },
    { id: 'rent', cents: 80_000, category: 'rent', at: '2026-12-03T15:00:00Z' },
    { id: 'not-mine', cents: 5_000, user: 'user-2', at: '2026-12-10T15:00:00Z' },
    { id: 'not-mine-in-6', cents: 5_000, user: 'user-2', at: '2026-10-10T15:00:00Z', months: 6 },
  ]);
  return { sqlite, db: createDb(d1) };
}

type Db = ReturnType<typeof createDb>;

/** Every row of the list, read in pages of `limit`. */
async function everyRow(db: Db, filters: Record<string, string>, limit: number) {
  const rows: Awaited<ReturnType<typeof listTransactionsPage>>['items'] = [];
  let cursor: string | undefined;
  do {
    const input = listTransactionsPageInput.parse({ ...filters, limit, cursor });
    const page = await listTransactionsPage(db, USER_ID, 'en', input);
    rows.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return rows;
}

const sharesOf = (rows: Awaited<ReturnType<typeof everyRow>>) =>
  rows.reduce((sum, row) => sum + Math.round(row.monthShare!.amount * 100), 0);

test('the list of a month holds what makes up its amount, and nothing else', async (t) => {
  const { db } = december(t);
  const filters = { spentMonth: '2026-12', spentCurrency: 'COP', categoryId: 'category-1' };

  const rows = await everyRow(db, filters, 200);

  assert.deepEqual(
    rows.map((row) => [row.id, row.amount, row.monthShare]),
    [
      ['last-instant', 0.17, { amount: 0.17, installment: 1 }],
      ['later-this-month', 7, { amount: 7, installment: 1 }],
      ['charged-in-usd-now', 1, { amount: 41, installment: 1 }],
      ['plain', 12.34, { amount: 12.34, installment: 1 }],
      // The first month takes the cent left over.
      ['december-in-3-first', 100, { amount: 33.34, installment: 1 }],
      ['first-instant', 0.11, { amount: 0.11, installment: 1 }],
      ['charged-in-usd', 1, { amount: 100, installment: 2 }],
      ['october-in-6', 100, { amount: 16.66, installment: 3 }],
      ['july-in-6-last', 60, { amount: 10, installment: 6 }],
      ['longest', 240, { amount: 10, installment: 24 }],
    ],
  );
});

test('small pages neither repeat nor skip a row', async (t) => {
  const { sqlite, db } = december(t);
  // An import gives many rows the same instant, spread ones among them.
  insert(
    sqlite,
    Array.from({ length: 7 }, (_, index) => ({
      id: `same-instant-${index}`,
      cents: 600,
      at: '2026-10-20T15:00:00Z',
      months: index % 2 ? 6 : 3,
    })),
  );
  const filters = { spentMonth: '2026-12', spentCurrency: 'COP' };
  const whole = (await everyRow(db, filters, 200)).map((row) => row.id);

  assert.equal(new Set(whole).size, whole.length);
  for (const limit of [1, 2, 3]) {
    assert.deepEqual(
      (await everyRow(db, filters, limit)).map((row) => row.id),
      whole,
    );
  }
});

test('every amount of the spending page is the sum of the list it opens', async (t) => {
  const { db } = december(t);
  const history = await getSpendingHistory(db, USER_ID, 'en', { months: 12 });
  const months = [history.month, ...history.earlierMonths];
  let compared = 0;

  for (const block of history.currencies) {
    for (const row of block.categories) {
      for (const [index, amount] of [row.amount, ...row.earlierAmounts].entries()) {
        const filters = { spentMonth: months[index]!, spentCurrency: block.currency, categoryId: row.categoryId };
        assert.equal(sharesOf(await everyRow(db, filters, 2)), Math.round(amount * 100), JSON.stringify(filters));
        if (amount > 0) compared += 1;
      }
    }
  }
  assert.ok(compared > 12);
});

test('a purchase in 6 months is in its first and last month, and out of the next one', async (t) => {
  const { db } = december(t);
  const shareIn = async (spentMonth: string) => {
    const rows = await everyRow(db, { spentMonth, spentCurrency: 'COP', categoryId: 'category-1' }, 200);
    const month = await getCategorySpending(db, USER_ID, 'en', { month: spentMonth });
    const spent = month.currencies
      .find((block) => block.currency === 'COP')
      ?.categories.find((row) => row.categoryId === 'category-1');
    assert.equal(sharesOf(rows), Math.round((spent?.amount ?? 0) * 100));
    return rows.find((row) => row.id === 'october-in-6')?.monthShare;
  };

  assert.equal(await shareIn('2026-09'), undefined);
  assert.deepEqual(await shareIn('2026-10'), { amount: 16.7, installment: 1 });
  assert.deepEqual(await shareIn('2027-03'), { amount: 16.66, installment: 6 });
  assert.equal(await shareIn('2027-04'), undefined);
});

test('the other filters narrow the month, and a list without one says nothing of shares', async (t) => {
  const { db } = december(t);
  const month = { spentMonth: '2026-12', spentCurrency: 'USD' };
  assert.deepEqual(
    (await everyRow(db, month, 200)).map((row) => row.id),
    ['paid-in-usd', 'paid-in-usd-in-3'],
  );
  assert.deepEqual(await everyRow(db, { ...month, sourceType: 'card', sourceId: 'card-1' }, 200), []);
  assert.ok((await everyRow(db, {}, 200)).every((row) => !('monthShare' in row)));
});

test('the longest search still fits in one statement beside a spent month', async (t) => {
  const { db } = december(t);
  const q = `expenses at alpha bravo charlie delta echo ${'界'.repeat(16)}`;
  const filters = { spentMonth: '2026-12', spentCurrency: 'COP', categoryId: 'category-1', type: 'expense', q };
  assert.deepEqual(await everyRow(db, { ...filters, sourceType: 'product', sourceId: 'product-1' }, 200), []);
});
