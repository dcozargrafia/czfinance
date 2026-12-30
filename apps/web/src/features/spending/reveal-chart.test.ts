import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartDistance } from './reveal-chart.ts';

// A 390x844 phone: the page scrolls between the top bar (65) and the bottom bar (779).
const view = { top: 65, bottom: 779 };

test('goes up until the chart starts just under the top bar', () => {
  assert.equal(chartDistance({ view, detail: { top: -535, bottom: 40 }, isPhone: true }), -616);
});

test('stays still when the whole chart already shows', () => {
  assert.equal(chartDistance({ view, detail: { top: 65, bottom: 640 }, isPhone: true }), 0);
});

test('goes up on a phone when only the end of it shows, since its title names the choice', () => {
  assert.equal(chartDistance({ view, detail: { top: 0, bottom: 575 }, isPhone: true }), -81);
});

test('goes down on a phone when its end is under the bottom bar, but never past its start', () => {
  assert.equal(chartDistance({ view, detail: { top: 300, bottom: 875 }, isPhone: true }), 112);
  assert.equal(chartDistance({ view, detail: { top: 100, bottom: 1000 }, isPhone: true }), 19);
});

test('stays still on a wide screen while a good part of it shows', () => {
  assert.equal(chartDistance({ view, detail: { top: -300, bottom: 260 }, isPhone: false }), 0);
});

test('goes up on a wide screen once it is out of sight', () => {
  assert.equal(chartDistance({ view, detail: { top: -500, bottom: 70 }, isPhone: false }), -581);
});
