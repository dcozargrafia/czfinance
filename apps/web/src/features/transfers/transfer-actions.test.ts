import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transferActions } from './transfer-actions.ts';

const origin = (over: Partial<Parameters<typeof transferActions>[0]> = {}) => ({
  converted: false,
  fromInbox: false,
  bankCharges: { lost: 0 },
  ...over,
});

test('a transfer recorded by hand is deleted, never undone', () => {
  assert.deepEqual(transferActions(origin(), false), { undo: false, undoAsks: false, remove: true });
});

test('a converted transfer can be undone or deleted, and undo never asks', () => {
  assert.deepEqual(transferActions(origin({ converted: true, bankCharges: { lost: 1 } }), false), {
    undo: true,
    undoAsks: false,
    remove: true,
  });
});

test('an inbox transfer is undone, never deleted', () => {
  assert.deepEqual(transferActions(origin({ fromInbox: true }), false), { undo: true, undoAsks: false, remove: false });
});

test('undoing an inbox transfer asks when one of its bank charges would be lost', () => {
  assert.equal(transferActions(origin({ fromInbox: true, bankCharges: { lost: 1 } }), false).undoAsks, true);
});

test('with a closed side a transfer is neither undone nor deleted, wherever it came from', () => {
  for (const over of [{}, { converted: true }, { fromInbox: true }]) {
    const { undo, remove } = transferActions(origin(over), true);
    assert.deepEqual({ undo, remove }, { undo: false, remove: false });
  }
});
