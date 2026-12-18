import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectSubscriptions, type SubscriptionCharge } from './detect-subscriptions.ts'

const NOW = '2026-12-18T12:00:00.000Z'
const SOURCE = { type: 'card' as const, id: 'card-1' }

/** A charge on the `day` of a month, same amount and text unless overridden. */
const charge = (id: string, occurredAt: string, over: Partial<SubscriptionCharge> = {}): SubscriptionCharge => ({
  id,
  description: 'Netflix',
  title: 'RECIBO NETFLIX',
  amountCents: 1299,
  currency: 'EUR',
  occurredAt: `${occurredAt}T09:00:00.000Z`,
  categoryId: 'cat-1',
  counterpartyId: 'cp-1',
  source: SOURCE,
  ...over,
})

const detect = (charges: SubscriptionCharge[], over: Partial<Parameters<typeof detectSubscriptions>[0]> = {}) =>
  detectSubscriptions({ charges, activeRecurring: [], dismissed: [], now: NOW, ...over })

test('a monthly charge repeated three times is one suggestion with the numbers to convert it', () => {
  const result = detect([
    charge('a', '2026-09-03'),
    charge('b', '2026-10-03'),
    charge('c', '2026-11-04', { amountCents: 1399 }),
  ])
  assert.equal(result.length, 1)
  assert.deepEqual(result[0], {
    key: 'expense|name|netflix|EUR|monthly',
    name: 'Netflix',
    frequency: 'monthly',
    amountCents: 1299,
    currency: 'EUR',
    source: SOURCE,
    categoryId: 'cat-1',
    counterpartyId: 'cp-1',
    lastChargeOn: '2026-11-04T09:00:00.000Z',
    chargeCount: 3,
    movementIds: ['a', 'b', 'c'],
  })
})

test('two charges are not a pattern', () => {
  assert.deepEqual(detect([charge('a', '2026-10-03'), charge('b', '2026-11-03')]), [])
})

test('an irregular gap breaks the run, so only the recent regular streak counts', () => {
  // Four charges, but a two-month hole before the last three: the streak is the three newest.
  const result = detect([
    charge('a', '2026-06-03'),
    charge('b', '2026-10-03'),
    charge('c', '2026-11-03'),
    charge('d', '2026-12-03'),
  ])
  assert.equal(result.length, 1)
  assert.deepEqual(result[0]!.movementIds, ['b', 'c', 'd'])
})

test('a charge 37 days after the previous one is outside the monthly band', () => {
  assert.deepEqual(
    detect([charge('a', '2026-10-01'), charge('b', '2026-11-07'), charge('c', '2026-12-07')]),
    [],
  )
})

test('an amount outside the 15% band is a different charge, not a price rise', () => {
  // Median stays at 1299; 1999 is 54% above and is left out, leaving only two charges.
  assert.deepEqual(
    detect([charge('a', '2026-09-03'), charge('b', '2026-10-03'), charge('c', '2026-11-03', { amountCents: 1999 })]),
    [],
  )
})

test('a small price rise stays inside the band, and the suggestion carries the median', () => {
  const result = detect([
    charge('a', '2026-09-03', { amountCents: 1000 }),
    charge('b', '2026-10-03', { amountCents: 1000 }),
    charge('c', '2026-11-03', { amountCents: 1150 }),
  ])
  assert.equal(result[0]?.amountCents, 1000)
  assert.equal(result[0]?.chargeCount, 3)
})

test('a cheap charge gets the 50-cent floor, so 4.99 and 5.20 stay together', () => {
  const result = detect([
    charge('a', '2026-09-03', { amountCents: 499 }),
    charge('b', '2026-10-03', { amountCents: 520 }),
    charge('c', '2026-11-03', { amountCents: 499 }),
  ])
  assert.equal(result.length, 1)
})

test('a yearly charge needs three years of evidence (36-month window)', () => {
  const result = detect([
    charge('a', '2023-12-01'),
    charge('b', '2024-12-02'),
    charge('c', '2025-12-01'),
  ])
  assert.equal(result.length, 1)
  assert.equal(result[0]?.frequency, 'yearly')
  assert.equal(result[0]?.key, 'expense|name|netflix|EUR|yearly')
})

test('a yearly charge whose last hit was over a year ago is no longer active', () => {
  assert.deepEqual(
    detect([charge('a', '2022-11-01'), charge('b', '2023-11-04'), charge('c', '2024-11-02')]),
    [],
  )
})

test('a monthly subscription cancelled two months ago is no longer suggested', () => {
  assert.deepEqual(
    detect([charge('a', '2026-08-03'), charge('b', '2026-09-03'), charge('c', '2026-10-03')]),
    [],
  )
})

test('the same subscription in another currency is another group', () => {
  const result = detect(
    [
      charge('a', '2026-09-03', { currency: 'EUR' }),
      charge('b', '2026-10-03', { currency: 'EUR' }),
      charge('c', '2026-11-03', { currency: 'EUR' }),
      charge('d', '2026-09-03', { currency: 'USD' }),
      charge('e', '2026-10-03', { currency: 'USD' }),
      charge('f', '2026-11-03', { currency: 'USD' }),
    ],
  )
  assert.deepEqual(
    result.map((s) => s.currency),
    ['EUR', 'USD'],
  )
})

test('a different concept without counterparty name is a different group; digits do not split one', () => {
  const result = detect([
    charge('a', '2026-09-03', { description: null, title: 'RECIBO 001 NETFLIX' }),
    charge('b', '2026-10-03', { description: null, title: 'RECIBO 002 NETFLIX' }),
    charge('c', '2026-11-03', { description: null, title: 'RECIBO 003 NETFLIX' }),
    charge('d', '2026-09-03', { description: null, title: 'PAGO SPOTIFY' }),
    charge('e', '2026-10-03', { description: null, title: 'PAGO SPOTIFY' }),
    charge('f', '2026-11-03', { description: null, title: 'PAGO SPOTIFY' }),
  ])
  assert.equal(result.length, 2)
})

test('the suggestion proposes the last charge source, the most used category, the shared contact', () => {
  const result = detect([
    charge('a', '2026-09-03', { categoryId: 'cat-2', counterpartyId: null, source: { type: 'product', id: 'p-old' } }),
    charge('b', '2026-10-03', { categoryId: 'cat-2', counterpartyId: null }),
    charge('c', '2026-11-03', { categoryId: 'cat-1', counterpartyId: null }),
  ])
  assert.equal(result[0]?.categoryId, 'cat-2')
  assert.equal(result[0]?.counterpartyId, null)
  assert.deepEqual(result[0]?.source, SOURCE)
})

test('an active recurring expense with that name suppresses the suggestion', () => {
  assert.deepEqual(
    detect([charge('a', '2026-09-03'), charge('b', '2026-10-03'), charge('c', '2026-11-03')], {
      activeRecurring: [{ name: 'netflix', counterpartyId: null }],
    }),
    [],
  )
})

test('a dismissed suggestion stays dismissed, but another cadence or currency still shows', () => {
  const charges = [charge('a', '2026-09-03'), charge('b', '2026-10-03'), charge('c', '2026-11-03')]
  assert.deepEqual(detect(charges, { dismissed: ['expense|name|netflix|EUR|monthly'] }), [])
  assert.equal(detect(charges, { dismissed: ['expense|name|netflix|EUR|yearly'] }).length, 1)
})

test('a weekly charge is not a subscription here', () => {
  const charges = ['2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24'].map((day, index) =>
    charge(String(index), day),
  )
  assert.deepEqual(detect(charges), [])
})

test('the suggestion name comes from the bank text, trimmed to 80 characters', () => {
  const long = 'SUSCRIPCION ' + 'X'.repeat(100)
  const result = detect([
    charge('a', '2026-09-03', { description: long }),
    charge('b', '2026-10-03', { description: long }),
    charge('c', '2026-11-03', { description: long }),
  ])
  assert.equal(result[0]?.name.length, 80)
})

test('two tiers of the same brand give one suggestion for the repeated tier each', () => {
  const result = detect([
    charge('a1', '2026-09-03', { amountCents: 999 }),
    charge('a2', '2026-10-03', { amountCents: 999 }),
    charge('a3', '2026-11-03', { amountCents: 999 }),
    charge('b1', '2026-09-05', { amountCents: 4999 }),
    charge('b2', '2026-10-05', { amountCents: 4999 }),
    charge('b3', '2026-11-05', { amountCents: 4999 }),
  ])
  assert.deepEqual(
    result.map((s) => s.amountCents).sort((x, y) => x - y),
    [999, 4999],
  )
})

test('a movement with no usable text is never grouped', () => {
  const charges = ['2026-09-03', '2026-10-03', '2026-11-03'].map((day, index) =>
    charge(String(index), day, { description: null, title: '12/03' }),
  )
  assert.deepEqual(detect(charges), [])
})

test('the suggestion key stays within what the dismiss endpoint accepts', () => {
  const long = 'SUSCRIPCION ' + 'X'.repeat(400)
  const result = detect([
    charge('a', '2026-09-03', { description: long }),
    charge('b', '2026-10-03', { description: long }),
    charge('c', '2026-11-03', { description: long }),
  ])
  assert.ok((result[0]?.key.length ?? 0) <= 300)
})
