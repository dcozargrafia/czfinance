import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayToIso, today } from './dates.ts';
import { resetTimeZoneForTests, setUserTimeZone, userTimeZone } from './time-zone.ts';

test('without a saved zone, days fall back to the device zone', (t) => {
  t.after(resetTimeZoneForTests);
  resetTimeZoneForTests();
  assert.equal(userTimeZone(), undefined);
  assert.equal(today(), new Date().toLocaleDateString('sv'));
  assert.equal(dayToIso('2026-10-20'), new Date('2026-10-20T12:00').toISOString());
});

test('setting the same zone again is a no-op', (t) => {
  t.after(resetTimeZoneForTests);
  assert.equal(setUserTimeZone('America/Bogota'), true);
  assert.equal(setUserTimeZone('America/Bogota'), false);
  assert.equal(dayToIso('2026-10-20'), '2026-10-20T17:00:00.000Z');
});

test('reset clears the saved zone', () => {
  setUserTimeZone('Asia/Tokyo');
  resetTimeZoneForTests();
  assert.equal(userTimeZone(), undefined);
});
