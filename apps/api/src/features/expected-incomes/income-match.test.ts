import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchArrivals, type Arrival, type AwaitedIncome } from './income-match.ts';

const salary = (over: Partial<AwaitedIncome> = {}): AwaitedIncome => ({
  id: 'salary',
  name: 'Nómina',
  currency: 'EUR',
  amountCents: 200_000,
  frequency: 'monthly',
  anchorOn: '2026-01-30',
  settledOn: '2026-10-31',
  arrivedOn: [],
  ...over,
});
const income = (over: Partial<Arrival> = {}): Arrival => ({
  day: '2026-11-30',
  amountCents: 200_000,
  currency: 'EUR',
  text: 'TRANSFERENCIA ACME SL',
  ...over,
});
const dates = (arrivals: (Arrival | null)[], ...incomes: AwaitedIncome[]) =>
  matchArrivals(arrivals, incomes).map((match) => match && `${match.income.id} ${match.dueOn}`);
const one = (arrival: Partial<Arrival>, ...incomes: AwaitedIncome[]) =>
  dates([income(arrival)], ...(incomes.length ? incomes : [salary()]))[0];

test('an income settles its date from 7 days before to 7 days after', () => {
  assert.equal(one({ day: '2026-11-22' }), null);
  assert.equal(one({ day: '2026-11-23' }), 'salary 2026-11-30');
  assert.equal(one({ day: '2026-12-07' }), 'salary 2026-11-30');
  assert.equal(one({ day: '2026-12-08' }), null);
});

test('the clamped days of February and the end of a year are dates like the rest', () => {
  assert.equal(one({ day: '2027-02-25' }), 'salary 2027-02-28');
  assert.equal(one({ day: '2028-03-01' }, salary({ anchorOn: '2026-01-31' })), 'salary 2028-02-29');
  assert.equal(one({ day: '2027-01-02' }), 'salary 2026-12-30');
});

test('a weekly income goes to the nearest date that waits', () => {
  const weekly = salary({ frequency: 'weekly', anchorOn: '2026-11-02', settledOn: null });
  assert.equal(one({ day: '2026-11-08' }, weekly), 'salary 2026-11-09');
  assert.equal(one({ day: '2026-11-11' }, weekly), 'salary 2026-11-09');
});

test('another amount settles it only with its name and close to it', () => {
  assert.equal(one({ amountCents: 205_000 }), null);
  assert.equal(one({ amountCents: 205_000, text: 'ABONO NOMINA NOV' }), 'salary 2026-11-30');
  assert.equal(one({ amountCents: 400_000, text: 'NOMINA' }), null);
  assert.equal(one({ amountCents: 205_000, text: 'NOMINATIVO' }), null);
});

test('another currency, an answered date and two that could be it settle nothing', () => {
  assert.equal(one({ currency: 'USD' }), null);
  assert.equal(one({}, salary({ settledOn: '2026-11-30' })), null);
  assert.equal(one({}, salary({ arrivedOn: ['2026-11-30'] })), null);
  assert.equal(one({}, salary(), salary({ id: 'other' })), null);
});

test('two incomes together never settle the same date: the exact one, then the nearest', () => {
  const close = income({ amountCents: 199_000, text: 'nomina' });
  assert.deepEqual(dates([close, income({ day: '2026-12-02' })], salary()), [null, 'salary 2026-11-30']);
  assert.deepEqual(dates([income({ day: '2026-11-26' }), null, income()], salary()), [null, null, 'salary 2026-11-30']);
});
