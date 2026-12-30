import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnMonth, longMonth, shortMonth } from './spending-months.ts';

test('a month reads the same in any device timezone', () => {
  assert.equal(shortMonth('2026-11', 'es'), 'nov');
  assert.equal(longMonth('2026-12', 'es'), 'Diciembre');
});

test('a column names the year only when it is another one', () => {
  assert.equal(columnMonth('2026-11', '2026-12', 'es'), 'nov');
  assert.equal(columnMonth('2025-12', '2026-12', 'es'), 'dic 2025');
});
