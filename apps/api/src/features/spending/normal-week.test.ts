import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalWeekPaceCents } from './normal-week.ts';

const TODAY = '2026-10-29';
// One expense in the middle of each of the last weeks, the most recent first.
const DAYS = ['2026-10-25', '2026-10-18', '2026-10-11', '2026-10-04', '2026-09-27', '2026-09-20', '2026-09-13'];
const weekly = (cents: number[]) => cents.map((amountCents, index) => ({ day: DAYS[index]!, amountCents }));

test('the pace is the week in the middle over seven days, rounded down', () => {
  assert.equal(normalWeekPaceCents(weekly([7000, 1400, 2100]), '2026-10-08', TODAY), 300);
  // An even number of weeks: halfway between the two in the middle, 1,750 over seven.
  assert.equal(normalWeekPaceCents(weekly([7000, 1400, 2100, 0]), '2026-10-01', TODAY), 250);
  assert.equal(normalWeekPaceCents(weekly([1000, 1000, 1000]), '2026-10-08', TODAY), 142);
});

test('the size of one payment does not matter: its week is the largest anyway', () => {
  const pace = (rent: number) => normalWeekPaceCents(weekly([rent, 1400, 2100]), '2026-10-08', TODAY);
  assert.equal(pace(90_000), pace(9_000_000));
});

test('a week without spending counts as zero', () => {
  assert.equal(normalWeekPaceCents(weekly([7000]), '2026-10-08', TODAY), 0);
});

test('there is no pace before three complete weeks', () => {
  assert.equal(normalWeekPaceCents([], null, TODAY), null);
  assert.equal(normalWeekPaceCents(weekly([700, 700, 700]), '2026-10-09', TODAY), null);
  assert.equal(normalWeekPaceCents(weekly([700, 700, 700]), '2026-10-08', TODAY), 100);
});

test('today is not over, so it does not count, and neither does what is older than eight weeks', () => {
  const steady = weekly([700, 700, 700, 700, 700, 700, 700]);
  const outside = [
    { day: TODAY, amountCents: 1_000_000 },
    { day: '2026-09-02', amountCents: 1_000_000 },
  ];
  assert.equal(normalWeekPaceCents([...steady, ...outside], '2026-01-01', TODAY), 100);
});

test('yesterday belongs to the last week, and the day seven days ago too', () => {
  const edges = [
    { day: '2026-10-28', amountCents: 350 },
    { day: '2026-10-22', amountCents: 350 },
    { day: '2026-10-21', amountCents: 700 },
    { day: '2026-10-08', amountCents: 700 },
  ];
  assert.equal(normalWeekPaceCents(edges, '2026-10-08', TODAY), 100);
});
