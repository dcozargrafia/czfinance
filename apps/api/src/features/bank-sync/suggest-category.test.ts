import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';

const { suggestCategories } = await import('./suggest-category.ts');

type Learned = Parameters<typeof suggestCategories>[0][number];
type Row = Parameters<ReturnType<typeof suggestCategories>>[0];

/** An accepted bank movement from Mercadona, booked under Groceries, unless the test says otherwise. */
const learned = (overrides: Partial<Learned> = {}): Learned => ({
  type: 'expense',
  title: 'COMPRA TARJ 1234 MERCADONA 12/03',
  description: 'Mercadona S.A.',
  bookedOn: '2026-11-10',
  categoryId: 'groceries',
  categoryKind: 'expense',
  system: false,
  ...overrides,
});

/** A pending row from the same counterparty. */
const row = (overrides: Partial<Row> = {}): Row => ({
  type: 'expense',
  title: 'COMPRA TARJ 5678 MERCADONA 19/04',
  description: 'Mercadona S.A.',
  ...overrides,
});

test('one earlier movement from the same counterparty is enough to suggest its category (S5)', () => {
  assert.equal(suggestCategories([learned()])(row()), 'groceries');
});

test('the counterparty matches regardless of case, accents and spacing, but never partially (S4)', () => {
  const suggest = suggestCategories([learned({ description: 'Café  Ñandú' })]);
  assert.equal(suggest(row({ description: 'CAFE ñandu' })), 'groceries');
  assert.equal(suggest(row({ description: ' café ñandú ' })), 'groceries');
  assert.equal(suggest(row({ description: 'Café Ñandú Madrid' })), undefined, 'no partial match');
});

test('without a counterparty the concept matches once its digits are removed (S4)', () => {
  const suggest = suggestCategories([learned({ description: null })]);
  assert.equal(suggest(row({ description: null })), 'groceries');
  assert.equal(suggest(row({ description: null, title: 'COMPRA TARJ 5678 LIDL 19/04' })), undefined);
});

test('a row with a counterparty is never matched by a concept learned without one (S4)', () => {
  assert.equal(suggestCategories([learned({ description: null })])(row()), undefined);
});

test('the most used category wins, and on a tie the most recent (S5)', () => {
  const most = suggestCategories([
    learned({ categoryId: 'eating-out', bookedOn: '2026-11-20' }),
    learned({ categoryId: 'groceries', bookedOn: '2026-11-01' }),
    learned({ categoryId: 'groceries', bookedOn: '2026-11-02' }),
  ]);
  assert.equal(most(row()), 'groceries');

  const tie = suggestCategories([
    learned({ categoryId: 'groceries', bookedOn: '2026-11-01' }),
    learned({ categoryId: 'eating-out', bookedOn: '2026-11-20' }),
  ]);
  assert.equal(tie(row()), 'eating-out');
});

test('an income row never gets an expense category learned from the same counterparty (S5)', () => {
  const suggest = suggestCategories([
    learned(),
    learned(),
    learned({ type: 'income', categoryId: 'refunds', categoryKind: 'income' }),
  ]);
  assert.equal(suggest(row({ type: 'income' })), 'refunds');
  assert.equal(suggestCategories([learned()])(row({ type: 'income' })), undefined);
});

test('the system "Other" categories are never suggested nor counted (S5)', () => {
  const suggest = suggestCategories([
    learned({ categoryId: 'other-expense', system: true }),
    learned({ categoryId: 'other-expense', system: true }),
    learned({ categoryId: 'groceries' }),
  ]);
  assert.equal(suggest(row()), 'groceries');
  assert.equal(suggestCategories([learned({ categoryId: 'other-expense', system: true })])(row()), undefined);
});

test('a new counterparty, or a row with neither counterparty nor concept, gets no suggestion (S9)', () => {
  const suggest = suggestCategories([learned()]);
  assert.equal(suggest(row({ description: 'Ikea' })), undefined);
  assert.equal(suggest(row({ description: null, title: null })), undefined);
  assert.equal(suggest(row({ description: '  ', title: '1234 5678' })), undefined);
});
