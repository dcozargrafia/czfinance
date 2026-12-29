import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardPayments } from './card-payments.ts';

const CYCLE = { lastCutOn: '2026-11-30', dueOn: '2026-12-20' };
const statement = (remainingCents: number, closedOn = '2026-11-30', dueOn = '2026-12-18') => ({
  closedOn,
  dueOn,
  remainingCents,
});

test('a recorded statement asks for what is left, on its own payment day', () => {
  assert.deepEqual(cardPayments({ ...CYCLE, statement: statement(5000), statementMissing: false }), [
    { closedOn: '2026-11-30', dueOn: '2026-12-18', remainingCents: 5000 },
  ]);
});

test('a paid statement asks for nothing', () => {
  assert.deepEqual(cardPayments({ ...CYCLE, statement: statement(0), statementMissing: false }), []);
});

test('a missing statement leaves its payment day without an amount', () => {
  const missing = { closedOn: '2026-11-30', dueOn: '2026-12-20', remainingCents: null };
  assert.deepEqual(cardPayments({ ...CYCLE, statement: null, statementMissing: true }), [missing]);
  const paidBefore = statement(0, '2026-10-31', '2026-11-20');
  assert.deepEqual(cardPayments({ ...CYCLE, statement: paidBefore, statementMissing: true }), [missing]);
});

test('an earlier statement still unpaid keeps its date and amount beside the missing one', () => {
  const earlier = statement(700, '2026-10-31', '2026-11-20');
  assert.deepEqual(cardPayments({ ...CYCLE, statement: earlier, statementMissing: true }), [
    { closedOn: '2026-10-31', dueOn: '2026-11-20', remainingCents: 700 },
    { closedOn: '2026-11-30', dueOn: '2026-12-20', remainingCents: null },
  ]);
});

test('a card without its payment day has no date to warn about', () => {
  assert.deepEqual(cardPayments({ lastCutOn: '2026-11-30', dueOn: null, statement: null, statementMissing: true }), []);
});
