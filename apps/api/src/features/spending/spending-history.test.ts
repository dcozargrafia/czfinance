import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CategoryExpense } from './category-spending.ts';
import { averageCents, completeMonths, spendingHistory } from './spending-history.ts';

const expense = (
  categoryId: string,
  amountCents: number,
  month: string,
  currency = 'EUR',
  installmentMonths: number | null = null,
): CategoryExpense => ({ categoryId, currency, amountCents, installmentMonths, month });

const december = { month: '2026-12', months: 3, firstExpenseMonth: '2024-01', primaryCurrency: 'EUR' };

test('the complete months are the ones before the current one, newest first, across a year', () => {
  assert.deepEqual(completeMonths('2027-02', 3, '2020-01'), ['2027-01', '2026-12', '2026-11']);
});

test('the months before the first expense are not complete months of the user', () => {
  assert.deepEqual(completeMonths('2026-12', 12, '2026-10'), ['2026-11', '2026-10']);
  assert.deepEqual(completeMonths('2026-12', 3, '2026-12'), []);
  assert.deepEqual(completeMonths('2026-12', 3, null), []);
});

test('the average counts the zeros, rounds to whole cents and needs one month', () => {
  assert.equal(averageCents([300, 0, 0]), 100);
  assert.equal(averageCents([100, 100, 0]), 67);
  assert.equal(averageCents([]), null);
});

test('each category has its month so far, its average and each earlier month', () => {
  const [block] = spendingHistory(
    [
      expense('food', 5000, '2026-12'),
      expense('food', 3000, '2026-11'),
      expense('food', 1000, '2026-11'),
      expense('food', 2000, '2026-09'),
      expense('food', 99999, '2026-08'),
    ],
    december,
  );

  assert.deepEqual(block?.categories, [
    { categoryId: 'food', amountCents: 5000, averageCents: 2000, earlierCents: [4000, 0, 2000] },
  ]);
});

test('a category or a currency at zero this month stays, and one out of the period does not', () => {
  const blocks = spendingHistory(
    [
      expense('food', 5000, '2026-12'),
      expense('clothes', 6000, '2026-11'),
      expense('old', 6000, '2026-08'),
      expense('travel', 900, '2026-10', 'USD'),
    ],
    december,
  );

  assert.deepEqual(
    blocks.map((block) => [block.currency, block.categories.map((row) => row.categoryId)]),
    [
      ['EUR', ['food', 'clothes']],
      ['USD', ['travel']],
    ],
  );
  assert.equal(blocks[0]?.categories[1]?.amountCents, 0);
});

test('the total adds up every category of its own currency only', () => {
  const [eur, usd] = spendingHistory(
    [
      expense('food', 5000, '2026-12'),
      expense('clothes', 6000, '2026-11'),
      expense('food', 3000, '2026-11'),
      expense('food', 700, '2026-12', 'USD'),
    ],
    december,
  );

  assert.deepEqual(eur?.total, { amountCents: 5000, averageCents: 3000, earlierCents: [9000, 0, 0] });
  assert.deepEqual(usd?.total, { amountCents: 700, averageCents: 0, earlierCents: [0, 0, 0] });
});

test('a spread purchase weighs only the share of each month, bought before the period or not', () => {
  // 600 over six months from August: 100 a month until January.
  const [block] = spendingHistory([expense('home', 600, '2026-08', 'EUR', 6)], december);

  assert.deepEqual(block?.total, { amountCents: 100, averageCents: 100, earlierCents: [100, 100, 100] });
});

test('the first month of a user has no average', () => {
  const [block] = spendingHistory([expense('food', 5000, '2026-12')], { ...december, firstExpenseMonth: '2026-12' });

  assert.deepEqual(block?.total, { amountCents: 5000, averageCents: null, earlierCents: [] });
});

test('the primary currency leads, and the categories go by this month, then by their average', () => {
  const blocks = spendingHistory(
    [
      expense('travel', 900, '2026-12', 'AUD'),
      expense('small', 100, '2026-11'),
      expense('big', 900, '2026-11'),
      expense('now', 50, '2026-12'),
    ],
    december,
  );

  assert.deepEqual(
    blocks.map((block) => block.currency),
    ['EUR', 'AUD'],
  );
  assert.deepEqual(
    blocks[0]?.categories.map((row) => row.categoryId),
    ['now', 'big', 'small'],
  );
});
