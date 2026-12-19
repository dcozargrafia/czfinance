import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adjustmentsFrom,
  assetsAndLiabilities,
  cardDebtOf,
  computeBalances,
  computeBalancesAt,
  currentBalanceOf,
  monthEnds,
  type Ledger,
  type LedgerPoint,
} from './compute-balances.ts';
import { at, ledger, none, transferBase } from './compute-balances.fixture.ts';

test('product balance = income − expense (incl. debit card) − sent + received + adjustments', () => {
  const balances = computeBalances(
    ledger({
      transactions: [
        {
          ...none,
          type: 'income',
          amountCents: 100_000,
          currency: 'COP',
          primaryAmountCents: null,
          productId: 'savings',
        },
        { ...none, type: 'expense', amountCents: 20_000, currency: 'COP', primaryAmountCents: null, cardId: 'debit' },
      ],
      transfers: [
        {
          ...transferBase,
          fromProductId: 'savings',
          toCashWalletId: 'wallet',
          sentAmountCents: 30_000,
          sentCurrency: 'COP',
          receivedAmountCents: 30_000,
          receivedCurrency: 'COP',
        },
        {
          ...transferBase,
          fromProductId: 'other',
          toProductId: 'savings',
          sentAmountCents: 5_000,
          sentCurrency: 'COP',
          receivedAmountCents: 5_000,
          receivedCurrency: 'COP',
        },
      ],
      adjustments: [{ ...none, productId: 'savings', currency: 'COP', deltaCents: -1_000 }],
    }),
  );
  assert.equal(
    currentBalanceOf(balances, { type: 'product', id: 'savings' }, 'COP'),
    100_000 - 20_000 - 30_000 + 5_000 - 1_000,
  );
  assert.equal(currentBalanceOf(balances, { type: 'cash_wallet', id: 'wallet' }, 'COP'), 30_000);
  assert.equal(currentBalanceOf(balances, { type: 'product', id: 'other' }, 'COP'), -5_000);
});

test('a transfer in transit leaves the origin but does not reach the destination yet', () => {
  const balances = computeBalances(
    ledger({
      transfers: [
        {
          ...transferBase,
          receivedAt: null,
          fromProductId: 'savings',
          toProductId: 'other',
          sentAmountCents: 40_000,
          sentCurrency: 'COP',
          receivedAmountCents: 40_000,
          receivedCurrency: 'COP',
        },
      ],
    }),
  );
  assert.equal(currentBalanceOf(balances, { type: 'product', id: 'savings' }, 'COP'), -40_000);
  assert.equal(currentBalanceOf(balances, { type: 'product', id: 'other' }, 'COP'), 0);
  assert.deepEqual(balances.inTransit, [{ currency: 'COP', amountCents: 40_000 }]);
});

test('credit card keeps debt per currency, valued at purchase-day cost, and leaves the product untouched', () => {
  const balances = computeBalances(
    ledger({
      transactions: [
        { ...none, type: 'expense', amountCents: 10_000_00, currency: 'COP', primaryAmountCents: null, cardId: 'visa' },
        { ...none, type: 'expense', amountCents: 5_00, currency: 'USD', primaryAmountCents: 20_000_00, cardId: 'visa' },
        { ...none, type: 'expense', amountCents: 5_00, currency: 'USD', primaryAmountCents: 22_000_00, cardId: 'visa' },
        // FX loss linked to the payment below: it carries what was paid above the cost basis.
        {
          ...none,
          type: 'expense',
          amountCents: 200_00,
          currency: 'COP',
          primaryAmountCents: null,
          productId: 'savings',
        },
      ],
      transfers: [
        // Paid 4 USD with 17,000 COP: 16,800 of cost basis moves as the transfer, 200 is the FX loss.
        {
          ...transferBase,
          fromProductId: 'savings',
          toCardId: 'visa',
          sentAmountCents: 16_800_00,
          sentCurrency: 'COP',
          receivedAmountCents: 4_00,
          receivedCurrency: 'USD',
          costBasisCents: 16_800_00,
        },
      ],
    }),
  );
  const visa = balances.creditCards[0]!;
  assert.deepEqual(cardDebtOf(balances, 'visa', 'USD'), { units: 6_00, basis: 25_200_00 });
  assert.deepEqual(cardDebtOf(balances, 'visa', 'COP'), { units: 10_000_00, basis: 10_000_00 });
  assert.equal(visa.totalCents, 10_000_00 + 25_200_00);
  assert.equal(visa.availableCents, 1_000_000_00 - visa.totalCents);
  assert.equal(currentBalanceOf(balances, { type: 'product', id: 'savings' }, 'COP'), -17_000_00);
});

const historyLedger = (overrides: Partial<LedgerPoint> = {}): LedgerPoint => ({
  ...ledger({
    transactions: [
      // January: the salary lands and a USD charge hits the credit card.
      {
        ...none,
        type: 'income',
        amountCents: 1_000_000,
        currency: 'COP',
        primaryAmountCents: null,
        productId: 'savings',
        occurredAt: at('2026-01-15T12:00:00Z'),
      },
      {
        ...none,
        type: 'expense',
        amountCents: 50_00,
        currency: 'USD',
        primaryAmountCents: 200_000,
        cardId: 'visa',
        occurredAt: at('2026-01-20T12:00:00Z'),
      },
      // February: rent leaves the savings account.
      {
        ...none,
        type: 'expense',
        amountCents: 300_000,
        currency: 'COP',
        primaryAmountCents: null,
        productId: 'savings',
        occurredAt: at('2026-02-10T12:00:00Z'),
      },
    ],
  }),
  at: at('2026-03-31T23:59:59Z'),
  ...overrides,
});

test('a balance point only counts the movements dated on or before it', () => {
  const point = historyLedger({});
  const january = computeBalancesAt({ ...point, at: at('2026-01-31T23:59:59Z') });
  const february = computeBalancesAt({ ...point, at: at('2026-02-28T23:59:59Z') });

  assert.equal(currentBalanceOf(january, { type: 'product', id: 'savings' }, 'COP'), 1_000_000);
  assert.equal(currentBalanceOf(february, { type: 'product', id: 'savings' }, 'COP'), 700_000);
  // A month-end point sees its own month's last day and never looks ahead to the next month.
  assert.deepEqual(assetsAndLiabilities(january), [
    { currency: 'COP', assetsCents: 1_000_000, liabilitiesCents: 200_000 },
  ]);
});

test('the foreign card charge counts at its purchase-day cost from its own month on', () => {
  const point = historyLedger({});
  assert.deepEqual(assetsAndLiabilities(computeBalancesAt({ ...point, at: at('2026-01-20T11:59:59Z') })), [
    { currency: 'COP', assetsCents: 1_000_000, liabilitiesCents: 0 },
  ]);
  assert.deepEqual(assetsAndLiabilities(computeBalancesAt({ ...point, at: at('2026-01-20T12:00:00Z') })), [
    { currency: 'COP', assetsCents: 1_000_000, liabilitiesCents: 200_000 },
  ]);
});

test('a transfer in transit shows at the month-end it was sent in, before the destination receives it', () => {
  const point = historyLedger({
    transfers: [
      {
        ...transferBase,
        fromProductId: 'savings',
        toProductId: 'other',
        sentAmountCents: 100_000,
        sentCurrency: 'COP',
        receivedAmountCents: 100_000,
        receivedCurrency: 'COP',
        sentAt: at('2026-02-27T12:00:00Z'),
        receivedAt: at('2026-03-02T12:00:00Z'),
      },
    ],
  });
  const february = computeBalancesAt({ ...point, at: at('2026-02-28T23:59:59Z') });
  const march = computeBalancesAt({ ...point, at: at('2026-03-31T23:59:59Z') });

  assert.equal(currentBalanceOf(february, { type: 'product', id: 'savings' }, 'COP'), 700_000 - 100_000);
  assert.equal(currentBalanceOf(february, { type: 'product', id: 'other' }, 'COP'), 0);
  assert.deepEqual(february.inTransit, [{ currency: 'COP', amountCents: 100_000 }]);
  assert.equal(currentBalanceOf(march, { type: 'product', id: 'other' }, 'COP'), 100_000);
  assert.deepEqual(march.inTransit, []);
});

// An observation of 10,000 on October 1st, written when the account had no movements, then a
// statement from 2025 imported afterwards: its 3,000,000 income is dated before the observation.
const importedAfterObservation = (adjustments: Ledger['adjustments'] = []): LedgerPoint => ({
  ...ledger({
    transactions: [
      {
        ...none,
        type: 'income',
        amountCents: 3_000_000_00,
        currency: 'COP',
        primaryAmountCents: null,
        productId: 'savings',
        occurredAt: at('2025-06-10T12:00:00Z'),
      },
      {
        ...none,
        type: 'expense',
        amountCents: 2_000_00,
        currency: 'COP',
        primaryAmountCents: null,
        productId: 'savings',
        occurredAt: at('2026-10-20T12:00:00Z'),
      },
    ],
    adjustments: [
      {
        ...none,
        productId: 'savings',
        currency: 'COP',
        observedBalanceCents: 10_000_00,
        deltaCents: 10_000_00,
        adjustedAt: at('2026-10-01T12:00:00Z'),
      },
      ...adjustments,
    ],
  }),
  at: at('2026-11-03T18:00:00Z'),
});
const savingsAt = (point: LedgerPoint, iso: string) =>
  currentBalanceOf(computeBalancesAt({ ...point, at: at(iso) }), { type: 'product', id: 'savings' }, 'COP');

test('an observed balance holds at its instant, even with movements imported later and dated before it', () => {
  const point = importedAfterObservation();
  // Before the observation the imported statement is all there is; from it on, the observed 10,000.
  assert.equal(savingsAt(point, '2026-09-30T23:59:59Z'), 3_000_000_00);
  assert.equal(savingsAt(point, '2026-10-31T23:59:59Z'), 10_000_00 - 2_000_00);
  assert.equal(currentBalanceOf(computeBalances(point), { type: 'product', id: 'savings' }, 'COP'), 8_000_00);
});

test('a later correction of the same account sets the balance it observed, not its stored delta twice', () => {
  // The correction written after the import: it read 3,008,000 and stored −3,000,000 to reach 8,000.
  const point = importedAfterObservation([
    {
      ...none,
      productId: 'savings',
      currency: 'COP',
      observedBalanceCents: 8_000_00,
      deltaCents: -3_000_000_00,
      adjustedAt: at('2026-11-03T17:30:00Z'),
    },
  ]);
  assert.equal(savingsAt(point, '2026-10-31T23:59:59Z'), 8_000_00);
  assert.equal(savingsAt(point, '2026-11-03T18:00:00Z'), 8_000_00);
});

test('adjustmentsFrom moves a correction before `from` with the difference it made at its own instant', () => {
  const point = importedAfterObservation();
  const moved = { ...point, ...adjustmentsFrom(point, at('2026-10-15T05:00:00Z')) };
  // The October 1st observation is before `from` and stays an anchor; nothing moves.
  assert.equal(savingsAt(moved, '2026-10-31T23:59:59Z'), 8_000_00);

  const corrected = importedAfterObservation([
    {
      ...none,
      productId: 'savings',
      currency: 'COP',
      observedBalanceCents: 9_000_00,
      deltaCents: 0,
      adjustedAt: at('2026-10-25T12:00:00Z'),
    },
  ]);
  const shifted = { ...corrected, ...adjustmentsFrom(corrected, at('2026-10-15T05:00:00Z')) };
  // The October 25 observation added 1,000; it counts from the 15th, and the 2,000 spent on the 20th still leaves.
  assert.equal(savingsAt(shifted, '2026-10-16T00:00:00Z'), 11_000_00);
  assert.equal(savingsAt(shifted, '2026-10-21T00:00:00Z'), 9_000_00);
  assert.equal(savingsAt(shifted, '2026-11-01T00:00:00Z'), 9_000_00);
});

test('a product carries its rate into the balance sheet; a cash wallet never has one', () => {
  const balances = computeBalances(ledger({}));
  assert.deepEqual(
    balances.accounts.map((a) => [a.ref.id, a.annualRateBps]),
    [
      ['savings', 900],
      ['other', null],
      ['wallet', null],
    ],
  );
});

test('month ends step back from the current month, which is "now"', () => {
  const now = at('2026-03-15T10:00:00Z');
  assert.deepEqual(
    monthEnds(3, now).map((d) => d.toISOString()),
    ['2026-01-31T23:59:59.999Z', '2026-02-28T23:59:59.999Z', '2026-03-15T10:00:00.000Z'],
  );
  // Across a year boundary, and a single point is just now.
  assert.deepEqual(
    monthEnds(2, at('2026-01-10T00:00:00Z')).map((d) => d.toISOString()),
    ['2025-12-31T23:59:59.999Z', '2026-01-10T00:00:00.000Z'],
  );
  assert.deepEqual(monthEnds(1, now), [now]);
});
