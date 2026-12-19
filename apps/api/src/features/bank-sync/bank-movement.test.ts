import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProviderTransaction } from './enable-banking-client.ts';
import '../../test/ts-imports.ts';

const { mapMovements } = await import('./bank-movement.ts');

// S8/S9: what a fetched movement becomes, and which ones are left out.

/** A movement in the shape the provider returns, with the validated columns (design, validation). */
const movement = (overrides: Partial<ProviderTransaction> = {}): ProviderTransaction => ({
  entry_reference: 'ref-1',
  status: 'BOOK',
  credit_debit_indicator: 'DBIT',
  transaction_amount: { amount: '45.50', currency: 'EUR' },
  booking_date: '2026-11-20',
  remittance_information: ['Compra', 'Mercadona'],
  ...overrides,
});

test('a booked movement maps to the inbox row: sign, cents, day, title and creditor (S8)', () => {
  const { movements, skipped, bookedThrough } = mapMovements(
    [
      movement(),
      movement({
        entry_reference: 'ref-2',
        credit_debit_indicator: 'CRDT',
        transaction_amount: { amount: '1200.00', currency: 'EUR' },
        booking_date: '2026-11-21',
        remittance_information: ['Nómina'],
        creditor: { name: 'Acme SL' },
      }),
    ],
    'EUR',
  );
  assert.deepEqual(movements, [
    {
      externalId: 'ref-1',
      type: 'expense',
      amountCents: 4550,
      bookedOn: '2026-11-20',
      title: 'Compra Mercadona',
      description: null,
    },
    {
      externalId: 'ref-2',
      type: 'income',
      amountCents: 120000,
      bookedOn: '2026-11-21',
      title: 'Nómina',
      description: 'Acme SL',
    },
  ]);
  assert.deepEqual(skipped, { notBooked: 0, withoutId: 0, otherCurrency: 0, unusable: 0 });
  assert.equal(bookedThrough, '2026-11-21');
});

test('a bank that sends one decimal is converted without rounding the cents away (Santander 999.9)', () => {
  const { movements } = mapMovements([movement({ transaction_amount: { amount: '999.9', currency: 'EUR' } })], 'EUR');
  assert.equal(movements[0]!.amountCents, 99990);
});

test('the debtor names the movement when there is no creditor', () => {
  const { movements } = mapMovements([movement({ creditor: null, debtor: { name: 'Ana García' } })], 'EUR');
  assert.equal(movements[0]!.description, 'Ana García');
});

test('only BOOK movements are kept: a pending one is counted, never stored', () => {
  const { movements, skipped, bookedThrough } = mapMovements(
    [movement({ status: 'PDNG', booking_date: '2026-11-30' }), movement({ entry_reference: 'ref-2' })],
    'EUR',
  );
  assert.deepEqual(
    movements.map((row) => row.externalId),
    ['ref-2'],
  );
  assert.equal(skipped.notBooked, 1);
  assert.equal(bookedThrough, '2026-11-20', 'an unbooked movement never moves the window');
});

test('a movement without any id is skipped and counted, never hashed (S8)', () => {
  const { movements, skipped } = mapMovements(
    [
      movement({ entry_reference: null, transaction_id: null }),
      movement({ entry_reference: null, transaction_id: 'tx-2' }),
    ],
    'EUR',
  );
  assert.deepEqual(
    movements.map((row) => row.externalId),
    ['tx-2'],
    'transaction_id is the fallback id',
  );
  assert.equal(skipped.withoutId, 1);
});

test('a movement in another currency is counted and left out, and still moves the window', () => {
  const { movements, skipped, bookedThrough } = mapMovements(
    [movement({ transaction_amount: { amount: '10.00', currency: 'USD' }, booking_date: '2026-11-25' })],
    'EUR',
  );
  assert.deepEqual(movements, []);
  assert.equal(skipped.otherCurrency, 1);
  assert.equal(bookedThrough, '2026-11-25');
});

test('a movement without an amount, a day or a direction is unusable and counted', () => {
  const { movements, skipped } = mapMovements(
    [
      movement({ transaction_amount: { amount: 'not-a-number', currency: 'EUR' } }),
      movement({ booking_date: null }),
      movement({ credit_debit_indicator: 'OTHR' }),
      movement({ transaction_amount: null }),
    ],
    'EUR',
  );
  assert.deepEqual(movements, []);
  assert.equal(skipped.unusable, 4);
});

test('a title longer than a movement title is cut to what a movement takes', () => {
  const { movements } = mapMovements([movement({ remittance_information: ['x'.repeat(300)] })], 'EUR');
  assert.equal(movements[0]!.title!.length, 120);
});
