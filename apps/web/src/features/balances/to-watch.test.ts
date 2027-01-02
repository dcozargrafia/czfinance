import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toWatch } from './to-watch.ts';

const row = (categoryId: string, amount: number, average: number | null) => ({ categoryId, amount, average });
const block = (currency: string, average: number | null, categories: ReturnType<typeof row>[]) => ({
  currency,
  total: { average },
  categories,
});
const limit = (categoryId: string, currency: string, left: number, close: boolean) => ({
  categoryId,
  currency,
  limit: 100,
  left,
  close,
});
/** The ids that need attention in one currency, with no limits set. */
const watched = (currency: string, usual: number | null, amount: number, average: number | null) =>
  toWatch(block(currency, usual, [row('a', amount, average)]), []).length === 1;

test('more than 20 % above the average is strict', () => {
  assert.equal(watched('EUR', 1000, 120, 100), false);
  assert.equal(watched('EUR', 1000, 120.01, 100), true);
});

test('at least 20 € above the average includes the 20', () => {
  assert.equal(watched('EUR', 1000, 59.99, 40), false);
  assert.equal(watched('EUR', 1000, 60, 40), true);
});

test('both conditions are needed: a big rise in percent can still be small money', () => {
  assert.equal(watched('EUR', 1000, 15, 3), false);
  assert.equal(watched('EUR', 1000, 1050, 1000), false);
});

test('a category that usually spends nothing appears once it reaches the minimum', () => {
  assert.equal(watched('EUR', 1000, 19.99, 0), false);
  assert.equal(watched('EUR', 1000, 20, 0), true);
  assert.equal(watched('EUR', 0, 20, 0), true);
  assert.equal(watched('EUR', 1000, 0, 0), false);
});

test('without a complete month there is no average to be above of', () => {
  assert.equal(watched('EUR', null, 5000, null), false);
});

test('another currency takes 1 % of its own usual month as the minimum', () => {
  assert.equal(watched('COP', 2_000_000, 29_999.99, 10_000), false);
  assert.equal(watched('COP', 2_000_000, 30_000, 10_000), true);
});

test('another currency that usually spends nothing has no minimum, so it raises no warning', () => {
  assert.equal(watched('USD', 0, 300, 0), false);
});

test('cents decide the edges, not floating point', () => {
  // 0.1 + 0.2 style amounts: 20.1 is 20.00 above 0.1, whatever the binary subtraction says.
  assert.equal(watched('EUR', 1000, 20.1, 0.1), true);
  assert.equal(watched('EUR', 1000, 84.21, 64.21), true);
});

test('a limit is the only rule of its category, even far above the average', () => {
  const spending = block('EUR', 1000, [row('a', 500, 10)]);
  assert.deepEqual(toWatch(spending, [limit('a', 'EUR', 500, false)]), []);
});

test('a close or exceeded limit appears with what is left, without any average', () => {
  const rows = [row('near', 90, null), row('over', 130, null)];
  const limits = [limit('near', 'EUR', 10, true), limit('over', 'EUR', -30, true)];
  assert.deepEqual(toWatch(block('EUR', null, rows), limits), [
    { ...rows[0], reason: { kind: 'limit', limit: 100, left: 10 } },
    { ...rows[1], reason: { kind: 'limit', limit: 100, left: -30 } },
  ]);
});

test('a limit belongs to its currency: the same category in another one follows its average', () => {
  const rows = [row('a', 300, 100)];
  const limits = [limit('a', 'COP', 5, true)];
  assert.deepEqual(toWatch(block('EUR', 1000, rows), limits), [
    { ...rows[0], reason: { kind: 'average', average: 100, above: 200 } },
  ]);
});

test('a category with more back than spent needs no look, whatever its usual month (#253)', () => {
  assert.equal(watched('EUR', 1000, -10, -100), false);
  assert.equal(watched('EUR', 1000, 0, -100), false);
});
