import assert from 'node:assert/strict';
import { test } from 'node:test';
import { todayIn } from '../../shared/dates.ts';
import { startOfDayIn } from '../../shared/day-range.ts';
import { joinedAt } from './joined-at.ts';

const HOUR_MS = 3_600_000;
const LATER = new Date('2027-06-01T00:00:00Z');
const at = (iso: string) => new Date(iso);

test('the same day keeps the time the expense already had', () => {
  const recorded = at('2026-11-10T20:15:30.123Z');
  assert.deepEqual(joinedAt('America/Bogota', recorded, at('2026-11-10T05:00:00Z'), LATER), recorded);
  // 02:00 UTC on the 11th is still the 10th in Bogotá.
  const night = at('2026-11-11T02:00:00Z');
  assert.deepEqual(joinedAt('America/Bogota', night, at('2026-11-10T05:00:00Z'), LATER), night);
});

test('another day takes its instant nearest to the time the expense had', () => {
  const recorded = at('2026-11-10T15:00:00Z');
  const joined = (day: string) => joinedAt('America/Bogota', recorded, startOfDayIn('America/Bogota', day), LATER);
  assert.equal(joined('2026-11-09').toISOString(), '2026-11-10T04:59:59.999Z');
  assert.equal(joined('2026-11-11').toISOString(), '2026-11-11T05:00:00.000Z');
});

test('the day is still the bank day where the clock changes', () => {
  // Spring forward and fall back, at night and at midnight, east and west of UTC.
  const changes: [timeZone: string, day: string, hours: number][] = [
    ['Europe/Madrid', '2026-03-29', 23],
    ['Europe/Madrid', '2026-10-25', 25],
    ['America/New_York', '2026-03-08', 23],
    ['America/New_York', '2026-11-01', 25],
    ['America/Santiago', '2026-09-06', 23],
    ['America/Santiago', '2026-04-04', 25],
    ['America/Havana', '2026-03-08', 23],
    ['America/Havana', '2026-11-01', 25],
  ];
  for (const [timeZone, day, hours] of changes) {
    const start = startOfDayIn(timeZone, day);
    const after = joinedAt(timeZone, new Date(start.getTime() + 60 * HOUR_MS), start, LATER);
    const before = joinedAt(timeZone, new Date(start.getTime() - 60 * HOUR_MS), start, LATER);
    const label = `${timeZone} ${day}`;
    assert.equal(todayIn(timeZone, after), day, label);
    assert.equal(todayIn(timeZone, before), day, label);
    assert.notEqual(todayIn(timeZone, new Date(after.getTime() + 1)), day, `${label}: the last instant`);
    assert.notEqual(todayIn(timeZone, new Date(before.getTime() - 1)), day, `${label}: the first instant`);
    assert.equal(after.getTime() + 1 - before.getTime(), hours * HOUR_MS, label);
  }
});

test('it is never later than now, once the bank day has started', () => {
  const now = at('2026-11-10T15:00:00Z');
  const today = at('2026-11-10T05:00:00Z');
  assert.deepEqual(joinedAt('America/Bogota', at('2026-11-12T15:00:00Z'), today, now), now);
  const tomorrow = at('2026-11-11T05:00:00Z');
  assert.deepEqual(joinedAt('America/Bogota', now, tomorrow, now), tomorrow);
});
