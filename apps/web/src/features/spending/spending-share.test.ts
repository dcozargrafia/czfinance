import assert from 'node:assert/strict';
import { test } from 'node:test';
import { belowOnePercent, spendingShare } from './spending-share.ts';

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
