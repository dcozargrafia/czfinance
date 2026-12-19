import assert from 'node:assert/strict';
import { test } from 'node:test';
import { categorySpending, previousMonthOf } from './category-spending.ts';

const expense = (
  categoryId: string,
  amountCents: number,
  month: string,
  currency = 'COP',
  installmentMonths: number | null = null,
) => ({
  categoryId,
  currency,
  amountCents,
  installmentMonths,
  month,
});

test('the month before January is December of the year before', () => {
  assert.equal(previousMonthOf('2027-01'), '2026-12');
  assert.equal(previousMonthOf('2026-11'), '2026-10');
});

test('expenses add up per category and currency, largest first, the primary currency first', () => {
  const blocks = categorySpending(
    [
      expense('food', 3000, '2026-11'),
      expense('rent', 9000, '2026-11'),
      expense('food', 2000, '2026-11'),
      expense('travel', 400, '2026-11', 'EUR'),
      expense('books', 100, '2026-11', 'BRL'),
    ],
    '2026-11',
    'COP',
  );

  assert.deepEqual(
    blocks.map((block) => block.currency),
    ['COP', 'BRL', 'EUR'],
  );
  assert.deepEqual(blocks[0], {
    currency: 'COP',
    totalCents: 14000,
    previousTotalCents: 0,
    categories: [
      { categoryId: 'rent', amountCents: 9000, previousAmountCents: 0 },
      { categoryId: 'food', amountCents: 5000, previousAmountCents: 0 },
    ],
  });
});

test('the previous month is counted apart, and a category it alone had shows no row', () => {
  const [block] = categorySpending(
    [
      expense('food', 5000, '2026-11'),
      expense('food', 4000, '2026-10'),
      expense('gifts', 700, '2026-10'),
      expense('food', 1, '2026-09'),
    ],
    '2026-11',
    'COP',
  );

  assert.equal(block?.totalCents, 5000);
  assert.equal(block?.previousTotalCents, 4700);
  assert.deepEqual(block?.categories, [{ categoryId: 'food', amountCents: 5000, previousAmountCents: 4000 }]);
});

test('a currency with no spending this month has no block, even when it spent the month before', () => {
  assert.deepEqual(categorySpending([expense('travel', 400, '2026-10', 'EUR')], '2026-11', 'COP'), []);
});

test('a spread purchase weighs only its share on the month and on the month before', () => {
  // 600,000 over six months from September: 100,000 in October and 100,000 in November.
  const [block] = categorySpending([expense('home', 60_000_000, '2026-09', 'COP', 6)], '2026-11', 'COP');

  assert.deepEqual(block?.categories, [
    { categoryId: 'home', amountCents: 10_000_000, previousAmountCents: 10_000_000 },
  ]);
});

test('a spread purchase that ended before the month weighs nothing on it', () => {
  assert.deepEqual(categorySpending([expense('home', 300, '2026-07', 'COP', 3)], '2026-11', 'COP'), []);
});
