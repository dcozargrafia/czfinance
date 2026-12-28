import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectSubscriptions, type SubscriptionCharge } from './detect-subscriptions.ts';

const NOW = '2026-12-18T12:00:00.000Z';
const SOURCE = { type: 'card' as const, id: 'card-1' };

/** A charge on the `day` of a month, same amount and text unless overridden. */
const charge = (id: string, occurredAt: string, over: Partial<SubscriptionCharge> = {}): SubscriptionCharge => ({
  id,
  description: 'Netflix',
  title: 'RECIBO NETFLIX',
  amountCents: 1299,
  currency: 'EUR',
  occurredAt: `${occurredAt}T09:00:00.000Z`,
  categoryId: 'cat-1',
  source: SOURCE,
  recurringExpenseId: null,
  ...over,
});

/** The same charge on the same day of several months. */
const plan = (id: string, months: string[], over: Partial<SubscriptionCharge> = {}, day = '03') =>
  months.map((month) => charge(`${id}-${month}`, `${month}-${day}`, over));

const AUTUMN = ['2026-10', '2026-11', '2026-12'];
const amounts = (suggestions: { amountCents: number }[]) =>
  suggestions.map((suggestion) => suggestion.amountCents).sort((a, b) => a - b);
const recurring = (over: Partial<Parameters<typeof detectSubscriptions>[0]['activeRecurring'][number]> = {}) => ({
  id: 'exp-1',
  name: 'Netflix',
  amountCents: 999,
  currency: 'EUR',
  frequency: 'monthly' as const,
  ...over,
});

const detect = (charges: SubscriptionCharge[], over: Partial<Parameters<typeof detectSubscriptions>[0]> = {}) =>
  detectSubscriptions({ charges, activeRecurring: [], dismissed: [], now: NOW, ...over });

test('a monthly charge repeated three times is one suggestion with the numbers to convert it', () => {
  const result = detect([
    charge('a', '2026-09-03'),
    charge('b', '2026-10-03'),
    charge('c', '2026-11-04', { amountCents: 1399 }),
  ]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0], {
    key: 'expense|name|netflix|EUR|monthly|1299',
    name: 'Netflix',
    frequency: 'monthly',
    amountCents: 1299,
    currency: 'EUR',
    source: SOURCE,
    categoryId: 'cat-1',
    lastChargeOn: '2026-11-04T09:00:00.000Z',
    chargeCount: 3,
    movementIds: ['a', 'b', 'c'],
  });
});

test('two charges are not a pattern', () => {
  assert.deepEqual(detect([charge('a', '2026-10-03'), charge('b', '2026-11-03')]), []);
});

test('an irregular gap breaks the run, so only the recent regular streak counts', () => {
  // Four charges, but a two-month hole before the last three: the streak is the three newest.
  const result = detect([
    charge('a', '2026-06-03'),
    charge('b', '2026-10-03'),
    charge('c', '2026-11-03'),
    charge('d', '2026-12-03'),
  ]);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0]!.movementIds, ['b', 'c', 'd']);
});

test('a charge 37 days after the previous one is outside the monthly band', () => {
  assert.deepEqual(detect([charge('a', '2026-10-01'), charge('b', '2026-11-07'), charge('c', '2026-12-07')]), []);
});

test('an amount outside the 15% band is a different charge, not a price rise', () => {
  // Median stays at 1299; 1999 is 54% above and is left out, leaving only two charges.
  assert.deepEqual(
    detect([charge('a', '2026-09-03'), charge('b', '2026-10-03'), charge('c', '2026-11-03', { amountCents: 1999 })]),
    [],
  );
});

test('a small price rise stays inside the band, and the suggestion carries the median', () => {
  const result = detect([
    charge('a', '2026-09-03', { amountCents: 1000 }),
    charge('b', '2026-10-03', { amountCents: 1000 }),
    charge('c', '2026-11-03', { amountCents: 1150 }),
  ]);
  assert.equal(result[0]?.amountCents, 1000);
  assert.equal(result[0]?.chargeCount, 3);
});

test('a cheap charge gets the 50-cent floor, so 4.99 and 5.20 stay together', () => {
  const result = detect([
    charge('a', '2026-09-03', { amountCents: 499 }),
    charge('b', '2026-10-03', { amountCents: 520 }),
    charge('c', '2026-11-03', { amountCents: 499 }),
  ]);
  assert.equal(result.length, 1);
});

test('a yearly charge needs three years of evidence (36-month window)', () => {
  const result = detect([charge('a', '2023-12-01'), charge('b', '2024-12-02'), charge('c', '2025-12-01')]);
  assert.equal(result.length, 1);
  assert.equal(result[0]?.frequency, 'yearly');
  assert.equal(result[0]?.key, 'expense|name|netflix|EUR|yearly|1299');
});

test('a yearly charge whose last hit was over a year ago is no longer active', () => {
  assert.deepEqual(detect([charge('a', '2022-11-01'), charge('b', '2023-11-04'), charge('c', '2024-11-02')]), []);
});

test('a monthly subscription cancelled two months ago is no longer suggested', () => {
  assert.deepEqual(detect([charge('a', '2026-08-03'), charge('b', '2026-09-03'), charge('c', '2026-10-03')]), []);
});

test('the same subscription in another currency is another group', () => {
  const result = detect([
    charge('a', '2026-09-03', { currency: 'EUR' }),
    charge('b', '2026-10-03', { currency: 'EUR' }),
    charge('c', '2026-11-03', { currency: 'EUR' }),
    charge('d', '2026-09-03', { currency: 'USD' }),
    charge('e', '2026-10-03', { currency: 'USD' }),
    charge('f', '2026-11-03', { currency: 'USD' }),
  ]);
  assert.deepEqual(
    result.map((s) => s.currency),
    ['EUR', 'USD'],
  );
});

test('a different concept without counterparty name is a different group; digits do not split one', () => {
  const result = detect([
    charge('a', '2026-09-03', { description: null, title: 'RECIBO 001 NETFLIX' }),
    charge('b', '2026-10-03', { description: null, title: 'RECIBO 002 NETFLIX' }),
    charge('c', '2026-11-03', { description: null, title: 'RECIBO 003 NETFLIX' }),
    charge('d', '2026-09-03', { description: null, title: 'PAGO SPOTIFY' }),
    charge('e', '2026-10-03', { description: null, title: 'PAGO SPOTIFY' }),
    charge('f', '2026-11-03', { description: null, title: 'PAGO SPOTIFY' }),
  ]);
  assert.equal(result.length, 2);
});

test('the suggestion proposes the last charge source, the most used category', () => {
  const result = detect([
    charge('a', '2026-09-03', { categoryId: 'cat-2', source: { type: 'product', id: 'p-old' } }),
    charge('b', '2026-10-03', { categoryId: 'cat-2' }),
    charge('c', '2026-11-03', { categoryId: 'cat-1' }),
  ]);
  assert.equal(result[0]?.categoryId, 'cat-2');
  assert.deepEqual(result[0]?.source, SOURCE);
});

test('an active recurring expense with that name suppresses the suggestion', () => {
  assert.deepEqual(
    detect([charge('a', '2026-09-03'), charge('b', '2026-10-03'), charge('c', '2026-11-03')], {
      activeRecurring: [recurring({ name: 'netflix' })],
    }),
    [],
  );
});

test('a dismissed suggestion stays dismissed, but another cadence or currency still shows', () => {
  const charges = [charge('a', '2026-09-03'), charge('b', '2026-10-03'), charge('c', '2026-11-03')];
  assert.deepEqual(detect(charges, { dismissed: ['expense|name|netflix|EUR|monthly|1299'] }), []);
  assert.equal(detect(charges, { dismissed: ['expense|name|netflix|EUR|yearly|1299'] }).length, 1);
});

test('a weekly charge is not a subscription here', () => {
  const charges = ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'].map((day, index) =>
    charge(String(index), day),
  );
  assert.deepEqual(detect(charges), []);
});

test('the suggestion name comes from the bank text, trimmed to 80 characters', () => {
  const long = 'SUSCRIPCION ' + 'X'.repeat(100);
  const result = detect([
    charge('a', '2026-09-03', { description: long }),
    charge('b', '2026-10-03', { description: long }),
    charge('c', '2026-11-03', { description: long }),
  ]);
  assert.equal(result[0]?.name.length, 80);
});

test('two tiers of the same brand give one suggestion for the repeated tier each', () => {
  const result = detect([
    charge('a1', '2026-09-03', { amountCents: 999 }),
    charge('a2', '2026-10-03', { amountCents: 999 }),
    charge('a3', '2026-11-03', { amountCents: 999 }),
    charge('b1', '2026-09-05', { amountCents: 4999 }),
    charge('b2', '2026-10-05', { amountCents: 4999 }),
    charge('b3', '2026-11-05', { amountCents: 4999 }),
  ]);
  assert.deepEqual(
    result.map((s) => s.amountCents).sort((x, y) => x - y),
    [999, 4999],
  );
});

test('a movement with no usable text is never grouped', () => {
  const charges = ['2026-09-03', '2026-10-03', '2026-11-03'].map((day, index) =>
    charge(String(index), day, { description: null, title: '12/03' }),
  );
  assert.deepEqual(detect(charges), []);
});

test('the suggestion key stays within what the dismiss endpoint accepts', () => {
  const long = 'SUSCRIPCION ' + 'X'.repeat(400);
  for (const over of [{ description: long }, { description: null, title: long }]) {
    const [suggestion] = detect(plan('a', AUTUMN, { ...over, amountCents: 999_999_999_999 }));
    assert.ok(suggestion && suggestion.key.length <= 300);
  }
});

const BASIC = plan('basic', AUTUMN, { amountCents: 999 });
const FAMILY = plan('family', AUTUMN, { amountCents: 4999 }, '05');

test('two plans of one merchant have different keys, and dismissing either leaves the other (#215)', () => {
  const both = detect([...BASIC, ...FAMILY]);
  assert.deepEqual(amounts(both), [999, 4999]);
  assert.equal(new Set(both.map((suggestion) => suggestion.key)).size, 2);
  for (const dismissed of both) {
    const left = detect([...BASIC, ...FAMILY], { dismissed: [dismissed.key] });
    assert.deepEqual(amounts(left), amounts(both.filter((suggestion) => suggestion !== dismissed)));
  }
  assert.deepEqual(detect([...BASIC, ...FAMILY], { dismissed: both.map((suggestion) => suggestion.key) }), []);
});

test('the other plan stays suggested after the dismissed one is cancelled', () => {
  const [basic] = detect(BASIC);
  const charges = [...BASIC, ...plan('family', [...AUTUMN, '2027-01', '2027-02', '2027-03'], { amountCents: 4999 })];
  assert.deepEqual(amounts(detect(charges, { dismissed: [basic!.key], now: '2027-03-18T12:00:00.000Z' })), [4999]);
});

test('a dismissed suggestion stays dismissed when its price changes, however much', () => {
  const [basic] = detect(BASIC);
  const spring = ['2027-01', '2027-02', '2027-03'];
  for (const amountCents of [1050, 1999, 499]) {
    const charges = [...BASIC, ...plan('new-price', spring, { amountCents })];
    const now = '2027-03-18T12:00:00.000Z';
    assert.equal(detect(charges, { now }).length, 1);
    assert.deepEqual(detect(charges, { now, dismissed: [basic!.key] }), []);
    // Even once the charges of the old price are out of the history.
    assert.deepEqual(detect(plan('new-price', spring, { amountCents }), { now, dismissed: [basic!.key] }), []);
  }
});

test('when both plans change price, one dismissal still hides one of them, the nearest', () => {
  const [basic] = detect(BASIC);
  const spring = ['2027-01', '2027-02', '2027-03'];
  const charges = [
    ...BASIC,
    ...FAMILY,
    ...plan('basic', spring, { amountCents: 1299 }),
    ...plan('family', spring, { amountCents: 5999 }, '05'),
  ];
  assert.deepEqual(amounts(detect(charges, { now: '2027-03-18T12:00:00.000Z', dismissed: [basic!.key] })), [5999]);
});

test('converting one plan leaves the other, whatever name it was given', () => {
  const linked = BASIC.map((row) => ({ ...row, recurringExpenseId: 'exp-1' }));
  for (const name of ['Netflix', 'Series'])
    assert.deepEqual(amounts(detect([...linked, ...FAMILY], { activeRecurring: [recurring({ name })] })), [4999]);
});

test('a converted plan is not suggested again from its later charges, renamed or at another price', () => {
  const linked = BASIC.map((row) => ({ ...row, recurringExpenseId: 'exp-1' }));
  for (const amountCents of [999, 1999]) {
    const later = plan('later', ['2027-01', '2027-02', '2027-03'], { amountCents });
    const now = '2027-03-18T12:00:00.000Z';
    assert.deepEqual(detect([...linked, ...later], { now, activeRecurring: [recurring({ name: 'Series' })] }), []);
  }
});

test('converting the yearly plan leaves the monthly one', () => {
  const yearly = [charge('y1', '2024-12-05'), charge('y2', '2025-12-05'), charge('y3', '2026-12-05')].map((row) => ({
    ...row,
    amountCents: 9999,
    recurringExpenseId: 'exp-1',
  }));
  const activeRecurring = [recurring({ amountCents: 9999, frequency: 'yearly' })];
  assert.deepEqual(amounts(detect([...yearly, ...BASIC], { activeRecurring })), [999]);
});

test('a dismissal stored before keys had an amount breaks nothing', () => {
  assert.equal(detect(BASIC, { dismissed: ['expense|name|netflix|EUR|monthly'] }).length, 1);
});
