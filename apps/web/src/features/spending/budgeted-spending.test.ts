import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withBudgets } from './budgeted-spending.ts';

const category = (id: string) => ({ id, name: id, icon: null, color: null });
const CATEGORIES = ['food', 'gifts'].map(category);
const row = (categoryId: string) => ({
  categoryId,
  name: categoryId,
  icon: null,
  color: null,
  amount: 5,
  average: 3,
  earlierAmounts: [3],
});
const block = (currency: string, ids: string[]) => ({
  currency,
  total: { amount: 5, average: 3, earlierAmounts: [3] },
  categories: ids.map(row),
});
const history = (currencies: ReturnType<typeof block>[], earlierMonths = ['2026-11']) => ({
  earlierMonths,
  currencies,
});
const eur = (categoryId: string) => ({ categoryId, currency: 'EUR' });

test('a budget goes only to the block of its currency, and the other one knows where it is', () => {
  const [inEur, inCop] = withBudgets(
    history([block('EUR', ['food']), block('COP', ['food'])]),
    [eur('food')],
    CATEGORIES,
    'EUR',
  );
  assert.deepEqual(inEur?.categories[0]?.budget, eur('food'));
  assert.equal(inCop?.categories.length, 1);
  assert.equal(inCop?.categories[0]?.budget, undefined);
  assert.equal(inCop?.categories[0]?.budgetCurrency, 'EUR');
});

test('a category with a budget and no spending follows the rest at zero, and no total moves', () => {
  const [inEur] = withBudgets(history([block('EUR', ['food'])]), [eur('gifts')], CATEGORIES, 'EUR');
  assert.deepEqual(
    inEur?.categories.map(({ categoryId, amount, average, earlierAmounts }) => [
      categoryId,
      amount,
      average,
      earlierAmounts,
    ]),
    [
      ['food', 5, 3, [3]],
      ['gifts', 0, 0, [0]],
    ],
  );
  assert.equal(inEur?.total.amount, 5);
});

test('without a complete month a category at zero has no average', () => {
  const [inEur] = withBudgets(history([], []), [eur('gifts')], CATEGORIES, 'EUR');
  assert.equal(inEur?.categories[0]?.average, null);
  assert.equal(inEur?.total.average, null);
});

test('a currency with only budgets takes its place: the primary one first', () => {
  const blocks = withBudgets(
    history([block('COP', ['food']), block('USD', ['food'])]),
    [eur('gifts')],
    CATEGORIES,
    'EUR',
  );
  assert.deepEqual(
    blocks.map(({ currency }) => currency),
    ['EUR', 'COP', 'USD'],
  );
});

test('unread budgets are unknown, not none', () => {
  const read = withBudgets(history([block('EUR', ['food'])]), [], CATEGORIES, 'EUR');
  const unread = withBudgets(history([block('EUR', ['food'])]), undefined, CATEGORIES, 'EUR');
  assert.equal(read[0]?.categories[0]?.budgetCurrency, null);
  assert.equal(unread[0]?.categories[0]?.budgetCurrency, undefined);
});
