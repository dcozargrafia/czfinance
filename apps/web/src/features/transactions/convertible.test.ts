import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertible, mergeProblem, type ConvertibleMovement } from './convertible.ts';

const movement = (over: Partial<ConvertibleMovement> = {}): ConvertibleMovement => ({
  type: 'expense',
  amount: 45.5,
  currency: 'EUR',
  installmentMonths: null,
  transferId: null,
  recurringExpenseId: null,
  source: { type: 'product' },
  ...over,
});

test('a plain movement can become a transfer', () => {
  assert.equal(convertible(movement()), true);
});

test('the four movements a transfer cannot absorb are refused (S6)', () => {
  const refusals: [string, ConvertibleMovement][] = [
    ['a purchase in instalments', movement({ installmentMonths: 3 })],
    ["a recurring expense's movement", movement({ recurringExpenseId: 'r1' })],
    ['a purchase with a card', movement({ source: { type: 'card' } })],
    ['a fee or FX difference of a transfer', movement({ transferId: 't1' })],
  ];
  for (const [label, value] of refusals) assert.equal(convertible(value), false, label);
});

test("an income on a card can become a transfer: it may be the card's payment (#244)", () => {
  assert.equal(convertible(movement({ type: 'income', source: { type: 'card' } })), true);
});

test('two movements of the same amount and currency merge when one is an expense and the other an income', () => {
  assert.equal(mergeProblem([movement(), movement({ type: 'income' })]), null);
});

test('merging needs exactly two movements', () => {
  assert.equal(mergeProblem([]), 'count');
  assert.equal(mergeProblem([movement()]), 'count');
  assert.equal(mergeProblem([movement(), movement({ type: 'income' }), movement({ type: 'income' })]), 'count');
});

test('either movement refusing conversion stops the merge', () => {
  assert.equal(mergeProblem([movement({ transferId: 't1' }), movement({ type: 'income' })]), 'not_convertible');
  assert.equal(
    mergeProblem([movement({ source: { type: 'card' } }), movement({ type: 'income' })]),
    'card_purchase',
    'a purchase with a card says why',
  );
});

test('merging needs one expense and one income, the same amount and the same currency', () => {
  assert.equal(mergeProblem([movement(), movement()]), 'types');
  assert.equal(mergeProblem([movement(), movement({ type: 'income', amount: 45.51 })]), 'amount');
  assert.equal(mergeProblem([movement(), movement({ type: 'income', currency: 'COP' })]), 'currency');
});

test("a card's payment merges with the movement it left from, in another currency too (#244, D7)", () => {
  const paid = { type: 'income', source: { type: 'card' } } as const;
  assert.equal(mergeProblem([movement(), movement(paid)]), null);
  assert.equal(mergeProblem([movement(paid), movement({ amount: 50, currency: 'USD' })]), null);
  assert.equal(mergeProblem([movement(), movement({ ...paid, amount: 45.51 })]), 'amount');
});
