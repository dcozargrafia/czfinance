import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';
import type { StoredSchedule } from './edit-schedule.ts';

const { editedSchedule } = await import('./edit-schedule.ts');
const { nextDueDate } = await import('./next-due-date.ts');

const schedule = (over: Partial<StoredSchedule> = {}): StoredSchedule => ({
  startsOn: '2026-01-31',
  nextDueOn: '2026-02-28',
  frequency: 'monthly',
  active: true,
  skippedOn: null,
  notifiedOn: null,
  pushNotifiedOn: null,
  ...over,
});
const after = (edited: { startsOn: string; nextDueOn: string; frequency: 'weekly' | 'monthly' | 'yearly' }) =>
  nextDueDate(edited.startsOn, edited.nextDueOn, edited.frequency);

test('a new date sets the day the later ones fall on', () => {
  const edited = editedSchedule(schedule(), { nextDueOn: '2026-03-10' }, null);
  assert.equal(edited.startsOn, '2026-03-10');
  assert.equal(after(edited), '2026-04-10');
});

test('monthly to yearly keeps the 31st behind a clamped date', () => {
  const edited = editedSchedule(schedule({ nextDueOn: '2026-04-30' }), { frequency: 'yearly' }, null);
  assert.equal(edited.startsOn, '2026-01-31');
  assert.equal(edited.nextDueOn, '2026-04-30');
});

test('leaving weekly counts the months from the next date, not from the first week', () => {
  const weekly = schedule({ startsOn: '2026-01-01', nextDueOn: '2026-01-29', frequency: 'weekly' });
  assert.equal(after(editedSchedule(weekly, { frequency: 'monthly' }, null)), '2026-02-28');
  assert.equal(after(editedSchedule(schedule(), { frequency: 'weekly' }, null)), '2026-03-07');
});

test('the next date stays after the last one settled', () => {
  for (const nextDueOn of ['2026-01-31', '2026-01-15'])
    assert.throws(() => editedSchedule(schedule(), { nextDueOn }, '2026-01-31'), { code: 'recurring_date_settled' });
  assert.equal(editedSchedule(schedule(), { nextDueOn: '2026-02-01' }, '2026-01-31').nextDueOn, '2026-02-01');
});

test('an earlier date than the announced one is announced; the announced one is not repeated', () => {
  const announced = schedule({ notifiedOn: '2026-02-28', pushNotifiedOn: '2026-02-28' });
  const earlier = editedSchedule(announced, { nextDueOn: '2026-02-20' }, '2026-01-31');
  assert.deepEqual([earlier.notifiedOn, earlier.pushNotifiedOn], ['2026-01-31', '2026-01-31']);
  const same = editedSchedule(announced, { frequency: 'yearly' }, '2026-01-31');
  assert.deepEqual([same.notifiedOn, same.pushNotifiedOn], ['2026-02-28', '2026-02-28']);
});

test('a skip that can no longer be undone is forgotten, one that can stays', () => {
  const skipped = schedule({ skippedOn: '2026-01-31' });
  assert.equal(editedSchedule(skipped, { nextDueOn: '2026-02-20' }, '2026-01-31').skippedOn, '2026-01-31');
  assert.equal(editedSchedule(skipped, { nextDueOn: '2026-05-20' }, '2026-01-31').skippedOn, null);
});
