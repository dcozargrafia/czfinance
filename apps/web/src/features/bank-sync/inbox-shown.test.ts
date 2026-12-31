import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { shownGroups } from './inbox-shown.ts';

const group = (name: string, count: number) => ({
  name,
  rows: Array.from({ length: count }, (_, index) => ({ id: `${name}${index + 1}` })),
});
const summary = (groups: { name: string; rows: unknown[]; total: number }[]) =>
  groups.map(({ name, rows, total }) => [name, rows.length, total]);

describe('shownGroups', () => {
  it('counts the rows across the accounts, and says which one it cut', () => {
    const { shown, next, firstHidden } = shownGroups([group('a', 20), group('b', 30), group('c', 4)], 25);
    assert.deepEqual(summary(shown), [
      ['a', 20, 20],
      ['b', 5, 30],
    ]);
    assert.deepEqual(summary(next), [['c', 0, 4]]);
    assert.equal(firstHidden, 'b6');
  });

  it('starts "See more" at the next account when the cut falls between two', () => {
    const { shown, next, firstHidden } = shownGroups([group('a', 25), group('b', 2)], 25);
    assert.deepEqual(summary(shown), [['a', 25, 25]]);
    assert.deepEqual(summary(next), [['b', 0, 2]]);
    assert.equal(firstHidden, 'b1');
  });

  it('hides nothing when everything fits', () => {
    const { shown, next, firstHidden } = shownGroups([group('a', 20), group('b', 5)], 25);
    assert.equal(shown.length, 2);
    assert.deepEqual(next, []);
    assert.equal(firstHidden, undefined);
  });
});
