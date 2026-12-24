import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lastSourceStorageKey } from '../../shared/last-source.ts';
import { initialSourceKey, mostUsedCategoryId } from './quick-defaults.ts';

const movement = (categoryId: string, { system = false, excluded = false } = {}) => ({
  category: { id: categoryId, system },
  excluded,
});

test('the remembered source is scoped to the user and the movement type', () => {
  assert.equal(lastSourceStorageKey('u1', 'expense'), 'dqfinance:last-source:u1:expense');
  assert.notEqual(lastSourceStorageKey('u1', 'expense'), lastSourceStorageKey('u2', 'expense'));
  assert.notEqual(lastSourceStorageKey('u1', 'expense'), lastSourceStorageKey('u1', 'income'));
});

test('the remembered source is proposed while it still exists', () => {
  assert.equal(initialSourceKey(['card:c1', 'product:p1'], 'product:p1'), 'product:p1');
});

test('a remembered source that is gone falls back like no memory at all', () => {
  assert.equal(initialSourceKey(['card:c1', 'product:p1'], 'product:deleted'), '');
  assert.equal(initialSourceKey(['card:c1'], 'product:deleted'), 'card:c1');
});

test('without a memory, a single source is proposed and several leave the choice empty', () => {
  assert.equal(initialSourceKey(['card:c1'], null), 'card:c1');
  assert.equal(initialSourceKey(['card:c1', 'product:p1'], null), '');
  assert.equal(initialSourceKey([], null), '');
});

test('the most used category wins', () => {
  const list = [movement('food'), movement('fuel'), movement('fuel'), movement('food'), movement('fuel')];
  assert.equal(mostUsedCategoryId(list, ['food', 'fuel']), 'fuel');
});

test('a tie goes to the category used most recently (the list comes newest first)', () => {
  const list = [movement('food'), movement('fuel'), movement('fuel'), movement('food')];
  assert.equal(mostUsedCategoryId(list, ['food', 'fuel']), 'food');
});

test('movements that do not count and system categories are ignored', () => {
  const list = [
    movement('refund', { excluded: true }),
    movement('refund', { excluded: true }),
    movement('fees', { system: true }),
    movement('fees', { system: true }),
    movement('food'),
  ];
  assert.equal(mostUsedCategoryId(list, ['refund', 'fees', 'food']), 'food');
});

test('a category the form cannot offer is ignored', () => {
  const list = [movement('archived'), movement('archived'), movement('food')];
  assert.equal(mostUsedCategoryId(list, ['food']), 'food');
});

test('no usable movement leaves no suggestion', () => {
  assert.equal(mostUsedCategoryId([], ['food']), undefined);
  assert.equal(mostUsedCategoryId([movement('food', { excluded: true })], ['food']), undefined);
});
