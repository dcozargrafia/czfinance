import assert from 'node:assert/strict';
import { test } from 'node:test';
import { budgetBalance } from './budget-balance.ts';

test('an exceeded budget shows a positive overage instead of a near-limit warning', () => {
  assert.deepEqual(budgetBalance({ left: -55.05, close: true }), { amount: 55.05, overLimit: true, close: false });
});

test('budgets at or below their limit keep their remaining amount and warning', () => {
  assert.deepEqual(budgetBalance({ left: 0, close: true }), { amount: 0, overLimit: false, close: true });
  assert.deepEqual(budgetBalance({ left: 10, close: true }), { amount: 10, overLimit: false, close: true });
  assert.deepEqual(budgetBalance({ left: 25, close: false }), { amount: 25, overLimit: false, close: false });
});
