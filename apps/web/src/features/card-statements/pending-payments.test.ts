import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pendingCardPayments } from './pending-payments.ts';

const card = (id: string, ...days: string[]) => ({ id, payments: days.map((dueOn) => ({ dueOn })) });
const pending = (...cards: ReturnType<typeof card>[]) =>
  pendingCardPayments(cards, '2026-12-25').map(({ cycle, payment }) => [cycle.id, payment.dueOn]);

test('a payment waits from 7 days before its day, across the end of the year', () => {
  assert.deepEqual(pending(card('visa', '2027-01-01')), [['visa', '2027-01-01']]);
  assert.deepEqual(pending(card('visa', '2027-01-02')), []);
});

test('a late payment stays, and the earliest goes first', () => {
  assert.deepEqual(pending(card('visa', '2026-12-28'), card('master', '2026-11-20', '2026-12-26'), card('paid')), [
    ['master', '2026-11-20'],
    ['master', '2026-12-26'],
    ['visa', '2026-12-28'],
  ]);
});
