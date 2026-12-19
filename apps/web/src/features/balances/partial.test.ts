import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partial, reached } from './partial.ts';

const summary = (...rows: [string, 'income' | 'expense', number][]) =>
  rows.map(([currency, type, amount]) => ({ currency, type, amount }));

test('a total that grew reads up, with a plus and how much it moved', () => {
  assert.deepEqual(partial(125000, 124875.7), { direction: 'up', sign: '+', amount: 124.3 });
});

test('a total that fell reads down, with a minus', () => {
  assert.deepEqual(partial(45000, 45500.5), { direction: 'down', sign: '−', amount: 500.5 });
});

test('a total that did not move shows no partial', () => {
  assert.equal(partial(45000, 45000), undefined);
  assert.equal(partial(0, 0), undefined);
});

test('the delta is measured in cents, so decimals do not drift', () => {
  assert.equal(partial(0.1 + 0.2, 0.3), undefined);
  assert.deepEqual(partial(45000.5, 45000), { direction: 'up', sign: '+', amount: 0.5 });
});

test('a currency the previous period never reached compares against zero', () => {
  assert.deepEqual(partial(125000, 0), { direction: 'up', sign: '+', amount: 125000 });
});

test('a currency only the previous period reached draws no line', () => {
  const now = summary(['COP', 'income', 125000]);
  const before = summary(['COP', 'income', 120000], ['USD', 'expense', 9]);
  assert.equal(reached(now, 'USD'), false);
  assert.equal(reached(before, 'USD'), true);
  assert.equal(reached(now, 'COP'), true);
});
