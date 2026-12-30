import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installmentPlan, monthAndYear } from './installment-plan.ts';

test('a purchase that divides takes the same each month, across the year', () => {
  assert.deepEqual(installmentPlan(600, 6, '2026-10-20'), {
    firstMonth: '2026-10',
    lastMonth: '2027-03',
    first: 100,
    later: 100,
  });
});

test('the cents that do not divide go to the first month', () => {
  const { first, later } = installmentPlan(100, 6, '2026-10-20');
  assert.deepEqual([first, later], [16.7, 16.66]);
});

test('a month reads the same in any device timezone', () => {
  assert.equal(monthAndYear('2026-12', 'es'), 'diciembre de 2026');
});
