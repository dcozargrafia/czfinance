import assert from 'node:assert/strict';
import { test } from 'node:test';
import { uncountedCardPayments } from './uncounted-card-payments.ts';

// On the 30th of December: cut on the 20th, paid on the 5th.
const CARD = {
  id: 'card-1',
  name: 'Visa',
  statementDay: 20,
  dueDay: 5,
  lastCutOn: '2026-12-20',
  dueOn: '2027-01-05',
  statement: null,
  statementMissing: true,
};
const recorded = (remainingCents: number) => ({
  ...CARD,
  statement: {
    closedOn: '2026-12-20',
    dueOn: '2027-01-05',
    paymentCents: remainingCents,
    paidCents: 0,
    remainingCents,
  },
  statementMissing: false,
});
const named = { cardId: 'card-1', name: 'Visa' };

test('a cut without its statement is one the user can record', () => {
  assert.deepEqual(uncountedCardPayments(CARD, 50_000, '2027-01-29'), [
    { ...named, dueOn: '2027-01-05', statement: 'missing' },
  ]);
});

test('the payment of a cut still to come has nothing to record yet', () => {
  assert.deepEqual(uncountedCardPayments(recorded(20_000), 50_000, '2027-02-05'), [
    { ...named, dueOn: '2027-02-05', statement: 'open' },
  ]);
});

test('a payment past the window is not told', () => {
  assert.deepEqual(uncountedCardPayments(recorded(20_000), 50_000, '2027-02-04'), []);
});

test('a card that owes nothing beyond its known statement has nothing else to pay', () => {
  assert.deepEqual(uncountedCardPayments(CARD, 0, '2027-02-05'), []);
  assert.deepEqual(uncountedCardPayments(recorded(20_000), 20_000, '2027-02-05'), []);
});

test('a card without its days has no date to tell', () => {
  const card = { ...CARD, statementDay: null, dueDay: null, lastCutOn: null, dueOn: null, statementMissing: false };
  assert.deepEqual(uncountedCardPayments(card, 50_000, '2027-01-29'), []);
});
