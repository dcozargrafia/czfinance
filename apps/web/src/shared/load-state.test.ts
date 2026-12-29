import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasFailed, isLoading, isMissing } from './load-state.ts';

const query = (state: Partial<Parameters<typeof hasFailed>[0]>) => ({
  data: undefined,
  error: null,
  errorUpdateCount: 0,
  isPlaceholderData: false,
  ...state,
});
const stateOf = (state: Parameters<typeof query>[0]) => {
  const read = query(state);
  return { failed: hasFailed(read), loading: isLoading(read), missing: isMissing(read) };
};
const error = new Error('down');

test('a first load only loads', () => {
  assert.deepEqual(stateOf({}), { failed: false, loading: true, missing: false });
});

test('a failure with no data leaves nothing to show', () => {
  assert.deepEqual(stateOf({ error, errorUpdateCount: 1 }), { failed: true, loading: false, missing: true });
});

test('a retry is still a failure, not a first load', () => {
  assert.deepEqual(stateOf({ errorUpdateCount: 1 }), { failed: true, loading: false, missing: true });
});

test('a retry that shows the rows of another month has none of its own', () => {
  const state = { data: [1], isPlaceholderData: true, errorUpdateCount: 1 };
  assert.deepEqual(stateOf(state), { failed: true, loading: false, missing: true });
});

test('a failed refresh keeps the data it had', () => {
  assert.deepEqual(stateOf({ data: [1], error, errorUpdateCount: 1 }), {
    failed: true,
    loading: false,
    missing: false,
  });
});

test('an answer clears an old failure, and an empty one is an answer', () => {
  assert.deepEqual(stateOf({ data: null, errorUpdateCount: 3 }), { failed: false, loading: false, missing: false });
});
