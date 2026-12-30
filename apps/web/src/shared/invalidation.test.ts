import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOT_INVALIDATED, invalidationGraph } from './invalidation.ts';
import { queryKeys } from './query-keys.ts';

const roots = new Set<string>(Object.values(queryKeys));
const covered = new Set<string>(Object.values(invalidationGraph).flat());

test('every query key root is refreshed by some change, or is listed as never refreshed', () => {
  for (const root of roots) {
    assert.ok(covered.has(root) || NOT_INVALIDATED.includes(root as never), `${root} is never invalidated`);
  }
});

test('the graph only names registered roots', () => {
  for (const [change, list] of Object.entries(invalidationGraph)) {
    for (const root of list) assert.ok(roots.has(root), `${change} names unknown root ${root}`);
  }
});

test('a movement refreshes every derived money view', () => {
  for (const root of [
    'balances',
    'transfers',
    'budgets',
    'card-cycles',
    'categories',
    'forecast',
    'calendar',
    'category-spending',
    // An income may be the one that was expected (#247).
    queryKeys.expectedIncomes,
  ]) {
    assert.ok((invalidationGraph.money as readonly string[]).includes(root), root);
  }
});

test('a card statement refreshes its card, the forecast and the calendar that read it', () => {
  assert.deepEqual([...invalidationGraph.cardStatements].sort(), ['calendar', 'card-cycles', 'forecast']);
});

test('a time zone change refreshes all user data', () => {
  for (const root of ['balances', 'transfers', 'documents']) {
    assert.ok((invalidationGraph.allUserData as readonly string[]).includes(root), root);
  }
});
