import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstRecurringError } from './recurring-outcome.ts';

test('nothing failed, so there is no error to show', () => {
  assert.equal(firstRecurringError(null, null), null);
});

test('a pending-list failure is shown on its own', () => {
  const pending = new Error('pending');
  assert.equal(firstRecurringError(pending, null), pending);
});

test('the schedule failure is shown when the pending list is fine', () => {
  const all = new Error('all');
  assert.equal(firstRecurringError(null, all), all);
});

test('when both failed, the pending list comes first', () => {
  const pending = new Error('pending');
  const all = new Error('all');
  assert.equal(firstRecurringError(pending, all), pending);
});
