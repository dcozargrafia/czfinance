import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTransactionsSearch } from './transactions-search.ts';

/** What the page reads: a missing filter and an undefined one are the same. */
const read = (search: Record<string, unknown>) => JSON.parse(JSON.stringify(parseTransactionsSearch(search)));

test('a spent month keeps the other filters and takes the place of the dates and the type', () => {
  assert.deepEqual(
    read({
      spentMonth: '2026-12',
      spentCurrency: 'EUR',
      categoryId: 'c1',
      q: 'sofa',
      type: 'income',
      from: '2026-12-01',
      to: '2026-12-31',
    }),
    { spentMonth: '2026-12', spentCurrency: 'EUR', categoryId: 'c1', q: 'sofa', type: 'expense' },
  );
});

test('a spent month that is wrong or incomplete is no filter, and the rest of the link still works', () => {
  for (const wrong of [
    { spentMonth: '2026-13', spentCurrency: 'EUR' },
    { spentMonth: 'december', spentCurrency: 'EUR' },
    { spentMonth: 202612, spentCurrency: 'EUR' },
    { spentMonth: '2026-12' },
    { spentCurrency: 'EUR' },
    { spentMonth: '2026-12', spentCurrency: 'euros' },
    { spentMonth: '2026-12', spentCurrency: 'ZZZ' },
  ]) {
    assert.deepEqual(read({ ...wrong, from: '2026-12-01', type: 'income' }), { from: '2026-12-01', type: 'income' });
  }
});
