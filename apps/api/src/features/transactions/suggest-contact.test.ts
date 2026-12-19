import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';

const { suggestContacts } = await import('./suggest-contact.ts');

type Learned = Parameters<typeof suggestContacts>[0][number];
type Row = Parameters<ReturnType<typeof suggestContacts>>[0];

/** A recorded movement from Mercadona, with the Mercadona contact, unless the test says otherwise. */
const learned = (overrides: Partial<Learned> = {}): Learned => ({
  type: 'expense',
  title: 'COMPRA TARJ 1234 MERCADONA 12/03',
  description: 'Mercadona S.A.',
  bookedOn: '2026-11-10',
  counterpartyId: 'mercadona',
  ...overrides,
});

/** A pending row from the same counterparty. */
const row = (overrides: Partial<Row> = {}): Row => ({
  type: 'expense',
  title: 'COMPRA TARJ 5678 MERCADONA 19/04',
  description: 'Mercadona S.A.',
  ...overrides,
});

test('one earlier movement from the same counterparty is enough to suggest its contact', () => {
  assert.equal(suggestContacts([learned()])(row()), 'mercadona');
});

test('the counterparty matches regardless of case, accents and spacing, but never partially', () => {
  const suggest = suggestContacts([learned({ description: 'Café  Ñandú' })]);
  assert.equal(suggest(row({ description: 'CAFE ñandu' })), 'mercadona');
  assert.equal(suggest(row({ description: ' café ñandú ' })), 'mercadona');
  assert.equal(suggest(row({ description: 'Café Ñandú Madrid' })), undefined, 'no partial match');
});

test('without a counterparty the concept matches once its digits are removed', () => {
  const suggest = suggestContacts([learned({ description: null })]);
  assert.equal(suggest(row({ description: null })), 'mercadona');
  assert.equal(suggest(row({ description: null, title: 'COMPRA TARJ 5678 LIDL 19/04' })), undefined);
});

test('a row with a counterparty is never matched by a concept learned without one', () => {
  assert.equal(suggestContacts([learned({ description: null })])(row()), undefined);
});

test('the most used contact wins, and on a tie the most recent', () => {
  const most = suggestContacts([
    learned({ counterpartyId: 'bar-pepe', bookedOn: '2026-11-20' }),
    learned({ counterpartyId: 'mercadona', bookedOn: '2026-11-01' }),
    learned({ counterpartyId: 'mercadona', bookedOn: '2026-11-02' }),
  ]);
  assert.equal(most(row()), 'mercadona');

  const tie = suggestContacts([
    learned({ counterpartyId: 'mercadona', bookedOn: '2026-11-01' }),
    learned({ counterpartyId: 'bar-pepe', bookedOn: '2026-11-20' }),
  ]);
  assert.equal(tie(row()), 'bar-pepe');
});

test('an income row never gets a contact learned from an expense of the same counterparty', () => {
  const suggest = suggestContacts([learned(), learned(), learned({ type: 'income', counterpartyId: 'refunds' })]);
  assert.equal(suggest(row({ type: 'income' })), 'refunds');
  assert.equal(suggestContacts([learned()])(row({ type: 'income' })), undefined);
});

test('a new counterparty, or a row with neither counterparty nor concept, gets no suggestion', () => {
  const suggest = suggestContacts([learned()]);
  assert.equal(suggest(row({ description: 'Ikea' })), undefined);
  assert.equal(suggest(row({ description: null, title: null })), undefined);
  assert.equal(suggest(row({ description: '  ', title: '1234 5678' })), undefined);
});
