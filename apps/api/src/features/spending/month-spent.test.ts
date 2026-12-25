import assert from 'node:assert/strict';
import { test } from 'node:test';
import { monthSpentCents } from './month-spent.ts';

test('a month carries its ordinary expenses and only its share of a spread one', () => {
  const ordinary = { amountCents: 200000, months: null, occurredAt: new Date('2026-10-05T15:00:00Z') };
  const spread = { amountCents: 600000, months: 6, occurredAt: new Date('2026-09-05T15:00:00Z') };
  assert.equal(monthSpentCents([ordinary, spread], 'UTC', '2026-10'), 300000);
  assert.equal(monthSpentCents([ordinary, spread], 'UTC', '2026-11'), 100000);
});

test("an expense belongs to the month of the user's clock", () => {
  // Already November in UTC, still the 31st of October in Bogota.
  const late = { amountCents: 5000, months: null, occurredAt: new Date('2026-11-01T03:00:00Z') };
  assert.equal(monthSpentCents([late], 'America/Bogota', '2026-10'), 5000);
  assert.equal(monthSpentCents([late], 'UTC', '2026-10'), 0);
});
