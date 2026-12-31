import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compoundTerms } from './compound-terms.ts';

const terms = (count: number, joiner = 'union all') => Array(count).fill('select 1').join(` ${joiner} `);

test('every compound operator adds a term, in any case', () => {
  assert.equal(compoundTerms('select 1'), 1);
  assert.equal(compoundTerms(terms(6)), 6);
  assert.equal(compoundTerms('SELECT 1 UNION SELECT 2\nINTERSECT SELECT 3 except select 4'), 4);
});

test('each subquery and each CTE counts apart, and the longest one is the answer', () => {
  assert.equal(compoundTerms(`select * from (${terms(3)}), (${terms(4)})`), 4);
  assert.equal(compoundTerms(`with a as (${terms(5)}), b as (${terms(3)}) select 1 from a, b`), 5);
  assert.equal(compoundTerms(`select 1 where 1 in (${terms(3)}) union all select 2`), 3);
  assert.equal(compoundTerms(`${terms(3)}; ${terms(3)}`), 3);
});

test('the word inside a string, a quoted name or a comment is not a term', () => {
  const quoted = `select 'it''s a union (', "union", \`except\`, [union all] /* union ( */ -- intersect )\n`;
  assert.equal(compoundTerms(quoted), 1);
  assert.equal(compoundTerms(`${quoted} union select 1, 2, 3, 4`), 2);
  assert.equal(compoundTerms('select reunion, union_id from credit_union'), 1);
});
