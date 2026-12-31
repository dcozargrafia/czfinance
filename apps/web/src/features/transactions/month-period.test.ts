import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMonthOffered, lastDayOf, monthEndingOn, periodUpTo } from './month-period.ts';

test('finds the last day of a month, leap years included', () => {
  assert.equal(lastDayOf('2025-11'), '2025-11-30');
  assert.equal(lastDayOf('2025-12'), '2025-12-31');
  assert.equal(lastDayOf('2024-02'), '2024-02-29');
  assert.equal(lastDayOf('2025-02'), '2025-02-28');
});

test('tells an end date that closes a month from any other day', () => {
  assert.equal(monthEndingOn('2025-11-30'), '2025-11');
  assert.equal(monthEndingOn('2025-12-31'), '2025-12');
  assert.equal(monthEndingOn('2024-02-28'), undefined);
  assert.equal(monthEndingOn(''), undefined);
});

test('goes to a month and what came before it', () => {
  assert.deepEqual(periodUpTo('2025-11', '2026-12', ''), { to: '2025-11-30' });
});

test('this month hides nothing, so a movement dated later stays', () => {
  assert.deepEqual(periodUpTo('2026-12', '2026-12', '2026-01-01'), { to: undefined });
});

test('keeps a start date up to the end of the month, and drops a later one', () => {
  assert.deepEqual(periodUpTo('2025-11', '2026-12', '2025-11-30'), { to: '2025-11-30' });
  assert.deepEqual(periodUpTo('2025-11', '2026-12', '2025-12-01'), { to: '2025-11-30', from: undefined });
});

test('offers the months from the first movement to this one', () => {
  const isOffered = (month: string, firstDay?: string) => isMonthOffered(month, firstDay, '2026-12');
  assert.equal(isOffered('2025-02', '2025-02-20'), true);
  assert.equal(isOffered('2025-01', '2025-02-20'), false);
  assert.equal(isOffered('2027-01', '2025-02-20'), false);
  assert.equal(isOffered('2019-01'), true);
  // The only movement is dated next year: this month is still a place to go.
  assert.equal(isOffered('2026-12', '2027-03-01'), true);
});
