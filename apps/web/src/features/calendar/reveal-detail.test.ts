import assert from 'node:assert/strict';
import { test } from 'node:test';
import { revealDistance } from './reveal-detail.ts';

// A 390x844 phone: the page scrolls between the top bar (65) and the bottom bar (779).
const view = { top: 65, bottom: 779 };

test('scrolls until the start of the detail shows', () => {
  assert.equal(revealDistance({ view, cell: { top: 764, bottom: 820 }, gridBottom: 820 }), 353);
});

test('stays still when the detail already shows', () => {
  assert.equal(revealDistance({ view, cell: { top: 131, bottom: 187 }, gridBottom: 467 }), 0);
});

test('never pushes the tapped cell out of a short screen', () => {
  const short = { top: 65, bottom: 503 };
  assert.equal(revealDistance({ view: short, cell: { top: 300, bottom: 356 }, gridBottom: 640 }), 235);
});

test('never scrolls back for a cell half hidden under the top bar', () => {
  assert.equal(revealDistance({ view, cell: { top: 40, bottom: 96 }, gridBottom: 700 }), 0);
});
