import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  inSummaryWindow,
  latestSummaryMonth,
  monthChangePercent,
  summarizeMonth,
  summaryMonthDue,
} from './monthly-summary.ts';

const at = (iso: string) => new Date(iso);

test('the summary of November is due from December 1 to 7 on the user’s own clock (#60)', () => {
  assert.equal(summaryMonthDue('America/Bogota', at('2026-12-01T13:17:00Z')), '2026-11');
  assert.equal(summaryMonthDue('America/Bogota', at('2026-12-07T13:17:00Z')), '2026-11');
  assert.equal(summaryMonthDue('America/Bogota', at('2026-12-08T13:17:00Z')), null);
  // The daily run is at 13:17 UTC: on November 30 it is already December 1 east of UTC+10:43.
  assert.equal(summaryMonthDue('Pacific/Auckland', at('2026-11-30T13:17:00Z')), '2026-11');
  assert.equal(summaryMonthDue('America/Bogota', at('2026-11-30T13:17:00Z')), null);
  // January looks back on the year before.
  assert.equal(summaryMonthDue('Europe/Madrid', at('2027-01-01T13:17:00Z')), '2026-12');
});

test('the run plans for the summary only on the days some timezone can be due (#60)', () => {
  assert.equal(inSummaryWindow(at('2026-11-29T13:17:00Z')), false);
  assert.equal(inSummaryWindow(at('2026-11-30T13:17:00Z')), true, 'UTC+14 is on December 1');
  assert.equal(inSummaryWindow(at('2026-12-01T13:17:00Z')), true);
  assert.equal(inSummaryWindow(at('2026-12-07T13:17:00Z')), true);
  assert.equal(inSummaryWindow(at('2026-12-08T13:17:00Z')), false);
  assert.equal(latestSummaryMonth(at('2026-11-30T13:17:00Z')), '2026-11');
  assert.equal(latestSummaryMonth(at('2026-11-29T13:17:00Z')), '2026-10');
});

const block = (categories: [string, number, number][], currency = 'EUR') => ({
  currency,
  totalCents: categories.reduce((sum, [, amount]) => sum + amount, 0),
  previousTotalCents: categories.reduce((sum, [, , previous]) => sum + previous, 0),
  categories: categories.map(([categoryId, amountCents, previousAmountCents]) => ({
    categoryId,
    amountCents,
    previousAmountCents,
  })),
});

test('the highlight is the largest rise in money, or the largest spend when nothing rose (#60)', () => {
  // Rent is the largest spend, restaurants rose the most in money, coffee the most in percent.
  const rising = summarizeMonth([
    block([
      ['rent', 80_000, 80_000],
      ['restaurants', 30_000, 10_000],
      ['coffee', 3_000, 500],
    ]),
  ]);
  assert.deepEqual(rising?.highlight, { kind: 'riser', categoryId: 'restaurants' });

  const falling = summarizeMonth([
    block([
      ['rent', 80_000, 80_000],
      ['restaurants', 5_000, 10_000],
    ]),
  ]);
  assert.deepEqual(falling?.highlight, { kind: 'top', categoryId: 'rent' });
});

test('a month with no spending has no summary, and the first currency block is the one summarized (#60)', () => {
  assert.equal(summarizeMonth([]), null);
  const summary = summarizeMonth([block([['food', 1_000, 0]], 'COP'), block([['food', 99_000, 0]], 'USD')]);
  assert.equal(summary?.currency, 'COP');
});

test('the change is whole percent against the month before, and absent when that month spent nothing (#60)', () => {
  const change = (total: number, previous: number) =>
    monthChangePercent({
      currency: 'EUR',
      totalCents: total,
      previousTotalCents: previous,
      highlight: { kind: 'top', categoryId: 'x' },
    });
  assert.equal(change(92_000, 100_000), -8);
  assert.equal(change(100_000, 30_000), 233);
  assert.equal(change(100_000, 100_000), 0);
  assert.equal(change(100_000, 0), null);
});

test('a month whose refunds covered its spending has no summary, and money back is never the highlight (#253)', () => {
  assert.equal(summarizeMonth([block([['clothes', -5_000, 0]])]), null);
  assert.equal(
    summarizeMonth([
      block([
        ['food', 5_000, 0],
        ['clothes', -5_000, 0],
      ]),
    ]),
    null,
  );
  // Clothes rose the most in money, from -900 to -100, but nothing was spent on it.
  const summary = summarizeMonth([
    block([
      ['food', 50_000, 40_000],
      ['clothes', -10_000, -90_000],
    ]),
  ]);
  assert.deepEqual(summary?.highlight, { kind: 'riser', categoryId: 'food' });
  assert.equal(monthChangePercent(summary!), null, 'nothing to compare with a month below zero');
});
