import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';

const { isSuggestedPair, suggestPairs } = await import('./suggest-pairs.ts');

type Row = Parameters<typeof isSuggestedPair>[0];

/** A pending row: an expense of 200 EUR on one account, unless the test says otherwise. */
const row = (overrides: Partial<Row> = {}): Row => ({
  id: 'row-1',
  type: 'expense',
  amountCents: 20000,
  currency: 'EUR',
  bookedOn: '2026-11-20',
  linkId: 'link-openbank',
  ...overrides,
});

/** The other half of the transfer: the same amount arriving on the other account. */
const income = (overrides: Partial<Row> = {}) =>
  row({ id: 'row-2', type: 'income', linkId: 'link-caixabank', ...overrides });

test('a transfer between own accounts is the same amount leaving one account and arriving at another (S6)', () => {
  assert.deepEqual(suggestPairs([row(), income()]), [{ expenseRowId: 'row-1', incomeRowId: 'row-2' }]);
  assert.equal(isSuggestedPair(row(), income()), true);
});

test('a day apart is a pair, more than a day is not (S6)', () => {
  assert.equal(suggestPairs([row(), income({ bookedOn: '2026-11-21' })]).length, 1, 'booked the next day');
  assert.equal(suggestPairs([row(), income({ bookedOn: '2026-11-19' })]).length, 1, 'booked the day before');
  assert.equal(suggestPairs([row(), income({ bookedOn: '2026-11-22' })]).length, 0, 'two days later');
  assert.equal(suggestPairs([row(), income({ bookedOn: '2026-11-02' })]).length, 0, 'across a month, not a day count');
});

test('two movements on the same account are never a transfer between accounts (S6)', () => {
  assert.deepEqual(suggestPairs([row(), income({ linkId: 'link-openbank' })]), []);
});

test('another amount, another currency or two movements of the same sign is never a pair (S6)', () => {
  assert.deepEqual(suggestPairs([row(), income({ amountCents: 20001 })]), []);
  assert.deepEqual(suggestPairs([row(), income({ currency: 'COP' })]), []);
  assert.deepEqual(suggestPairs([row(), row({ id: 'row-2', linkId: 'link-caixabank' })]), []);
  assert.deepEqual(suggestPairs([income({ id: 'row-1' }), income()]), []);
});

test('a pair takes the expense first and leaves both halves out of the next pair (S6)', () => {
  const rows = [
    row({ id: 'expense-late', bookedOn: '2026-11-21' }),
    income({ id: 'income-1' }),
    income({ id: 'income-2' }),
  ];
  assert.deepEqual(suggestPairs(rows), [{ expenseRowId: 'expense-late', incomeRowId: 'income-1' }]);

  const two = suggestPairs([
    row({ id: 'expense-1' }),
    row({ id: 'expense-2', amountCents: 5000 }),
    income({ id: 'income-1' }),
    income({ id: 'income-2', amountCents: 5000 }),
  ]);
  assert.deepEqual(two, [
    { expenseRowId: 'expense-1', incomeRowId: 'income-1' },
    { expenseRowId: 'expense-2', incomeRowId: 'income-2' },
  ]);
});

test('accept-pair holds the same rule, with the expense given first (S6)', () => {
  assert.equal(isSuggestedPair(row(), income()), true);
  assert.equal(isSuggestedPair(income(), row()), false, 'the roles are not interchangeable');
  assert.equal(isSuggestedPair(row({ type: 'income' }), income()), false, 'two incomes');
  assert.equal(isSuggestedPair(row(), income({ linkId: 'link-openbank' })), false, 'the same account');
  assert.equal(isSuggestedPair(row(), income({ amountCents: 1 })), false);
  assert.equal(isSuggestedPair(row(), income({ currency: 'COP' })), false);
  assert.equal(isSuggestedPair(row(), income({ bookedOn: '2026-11-25' })), false);
});
