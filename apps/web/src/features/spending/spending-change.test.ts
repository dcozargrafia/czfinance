import assert from 'node:assert/strict';
import { test } from 'node:test';
import { belowOnePercent, spendingChange, spendingShare } from './spending-change.ts';

test('a category with no spending the month before is new', () => {
  assert.deepEqual(spendingChange(120, 0), { kind: 'new' });
});

test('a higher amount is up by the rounded percentage over the previous month', () => {
  assert.deepEqual(spendingChange(112, 100), { kind: 'up', percent: 12 });
  assert.deepEqual(spendingChange(12.5, 10), { kind: 'up', percent: 25 });
});

test('a lower amount is down by the rounded percentage over the previous month', () => {
  assert.deepEqual(spendingChange(95, 100), { kind: 'down', percent: 5 });
});

test('the same amount is equal', () => {
  assert.deepEqual(spendingChange(100, 100), { kind: 'equal' });
});

test('percentages round to the nearest whole percent, and a change below half a percent is equal', () => {
  assert.deepEqual(spendingChange(112.4, 100), { kind: 'up', percent: 12 });
  assert.deepEqual(spendingChange(112.5, 100), { kind: 'up', percent: 13 });
  assert.deepEqual(spendingChange(87.5, 100), { kind: 'down', percent: 13 });
  assert.deepEqual(spendingChange(100.4, 100), { kind: 'equal' });
});

test('the share is the rounded percentage of the currency total', () => {
  assert.equal(spendingShare(25, 200), 13);
  assert.equal(spendingShare(1, 3), 33);
  assert.equal(spendingShare(0, 100), 0);
  assert.equal(spendingShare(10, 0), 0);
});

test('a spending that rounds to no share is below one percent, never zero', () => {
  assert.equal(belowOnePercent(12_000, 2_858_500), true);
  assert.equal(belowOnePercent(15_000, 2_858_500), false);
  assert.equal(belowOnePercent(0, 2_858_500), false);
});
