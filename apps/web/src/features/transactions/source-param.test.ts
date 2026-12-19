import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseSourceParam } from './source-param.ts';

for (const type of ['product', 'cash_wallet', 'card'] as const) {
  test(`parseSourceParam reads a ${type} source from the URL`, () => {
    assert.deepEqual(parseSourceParam(`${type}:source-1`), { type, id: 'source-1' });
  });
}

test('parseSourceParam rejects missing or malformed sources', () => {
  for (const value of [undefined, '', 'bank:source-1', 'card', 'card:', 'card: ', 'card:two words', 'card:id:extra']) {
    assert.equal(parseSourceParam(value), undefined, value);
  }
});
