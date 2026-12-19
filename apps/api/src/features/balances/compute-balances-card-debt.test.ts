import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assetsAndLiabilities,
  cardDebtOf,
  computeBalances,
  computeBalancesAt,
  type Ledger,
  type LedgerPoint,
} from './compute-balances.ts';
import { at, ledger, none, transferBase } from './compute-balances.fixture.ts';

// Foreign-currency debt on a credit card: how adjustments and payments move its cost basis.
const foreignDebtLedger = (overrides: Partial<Ledger> = {}): Ledger =>
  ledger({
    // 100 USD bought at 4,000 COP: the card owes 400,000 COP for it.
    transactions: [
      {
        ...none,
        type: 'expense',
        amountCents: 100_00,
        currency: 'USD',
        primaryAmountCents: 400_000_00,
        cardId: 'visa',
      },
    ],
    ...overrides,
  });

test('a fully paid currency disappears and leaves no basis for the next charge', () => {
  const point = foreignDebtLedger({
    transfers: [
      {
        ...transferBase,
        sentAt: none.occurredAt,
        receivedAt: none.occurredAt,
        fromProductId: 'savings',
        toCardId: 'visa',
        sentAmountCents: 390_000_00,
        sentCurrency: 'COP',
        receivedAmountCents: 100_00,
        receivedCurrency: 'USD',
        costBasisCents: 390_000_00,
      },
    ],
  });
  assert.deepEqual(computeBalances(point).creditCards[0]!.debts, []);
  point.transactions.push({ ...point.transactions[0]!, occurredAt: new Date(none.occurredAt.getTime() + 1) });
  assert.deepEqual(cardDebtOf(computeBalances(point), 'visa', 'USD'), { units: 100_00, basis: 400_000_00 });
});

test('an adjustment on foreign debt scales the cost basis at the average purchase rate', () => {
  const balances = computeBalances(
    foreignDebtLedger({ adjustments: [{ ...none, cardId: 'visa', currency: 'USD', deltaCents: 50_00 }] }),
  );
  assert.deepEqual(cardDebtOf(balances, 'visa', 'USD'), { units: 150_00, basis: 600_000_00 });
  // The card total is in COP: the 50 USD added are worth 200,000 COP, not 0 and not 50 COP.
  assert.equal(balances.creditCards[0]!.totalCents, 600_000_00);
});

test('a payment adjustment lowers the foreign units and the cost basis in the same proportion', () => {
  const balances = computeBalances(
    foreignDebtLedger({ adjustments: [{ ...none, cardId: 'visa', currency: 'USD', deltaCents: -50_00 }] }),
  );
  assert.deepEqual(cardDebtOf(balances, 'visa', 'USD'), { units: 50_00, basis: 200_000_00 });
  assert.equal(balances.creditCards[0]!.totalCents, 200_000_00);
});

test('an adjustment in the card own currency keeps counting at nominal value', () => {
  const balances = computeBalances(
    ledger({
      transactions: [
        {
          ...none,
          type: 'expense',
          amountCents: 100_000_00,
          currency: 'COP',
          primaryAmountCents: null,
          cardId: 'visa',
        },
      ],
      adjustments: [{ ...none, cardId: 'visa', currency: 'COP', deltaCents: 50_000_00 }],
    }),
  );
  assert.deepEqual(cardDebtOf(balances, 'visa', 'COP'), { units: 150_000_00, basis: 150_000_00 });
  assert.equal(balances.creditCards[0]!.debts[0]!.costBasisCents, null);
  assert.equal(balances.creditCards[0]!.totalCents, 150_000_00);
});

test('an adjustment in a currency with no debt yet has no rate to apply and stays in its own currency', () => {
  const balances = computeBalances(
    ledger({
      transactions: [
        {
          ...none,
          type: 'expense',
          amountCents: 100_000_00,
          currency: 'COP',
          primaryAmountCents: null,
          cardId: 'visa',
        },
      ],
      adjustments: [{ ...none, cardId: 'visa', currency: 'USD', deltaCents: 50_00 }],
    }),
  );
  // Without a rate the USD debt is recorded as USD, with no cost basis: it is never mixed into the COP total.
  assert.deepEqual(cardDebtOf(balances, 'visa', 'USD'), { units: 50_00, basis: 0 });
  assert.equal(balances.creditCards[0]!.totalCents, 100_000_00);
});

test('a backdated adjustment keeps the rate of its own instant when a later charge arrives', () => {
  // January: 100 USD at 4,000. The +50 USD adjustment is dated January 15, after that charge.
  // March: another 100 USD, now at 5,000.
  const point: LedgerPoint = {
    ...ledger({
      transactions: [
        {
          ...none,
          type: 'expense',
          amountCents: 100_00,
          currency: 'USD',
          primaryAmountCents: 400_000_00,
          cardId: 'visa',
          occurredAt: at('2026-01-10T12:00:00Z'),
        },
        {
          ...none,
          type: 'expense',
          amountCents: 100_00,
          currency: 'USD',
          primaryAmountCents: 500_000_00,
          cardId: 'visa',
          occurredAt: at('2026-03-10T12:00:00Z'),
        },
      ],
      adjustments: [
        { ...none, cardId: 'visa', currency: 'USD', deltaCents: 50_00, adjustedAt: at('2026-01-15T12:00:00Z') },
      ],
    }),
    at: at('2026-04-01T00:00:00Z'),
  };

  // February: 100 USD at 4,000 plus 50 USD at that same rate = 600,000 COP of cost basis.
  const february = computeBalancesAt({ ...point, at: at('2026-02-01T00:00:00Z') });
  assert.deepEqual(cardDebtOf(february, 'visa', 'USD'), { units: 150_00, basis: 600_000_00 });
  // April: the March charge adds 500,000 on top; the adjustment keeps its 200,000.
  const april = computeBalancesAt(point);
  assert.deepEqual(cardDebtOf(april, 'visa', 'USD'), { units: 250_00, basis: 1_100_000_00 });

  // The debt that reaches assetsAndLiabilities moves exactly the March charge, with no phantom.
  const februaryLiabilities = assetsAndLiabilities(february)[0]!.liabilitiesCents;
  const aprilLiabilities = assetsAndLiabilities(april)[0]!.liabilitiesCents;
  assert.equal(februaryLiabilities, 600_000_00);
  assert.equal(aprilLiabilities, 1_100_000_00);
  assert.equal(aprilLiabilities - februaryLiabilities, 500_000_00);
});

test('a refund leaves negative units and basis, and an adjustment on that credit keeps a positive rate', () => {
  // 100 USD at 4,000, then a refund of 150 USD at 5,000: the card is in credit, so both signs flip.
  const point: LedgerPoint = {
    ...ledger({
      transactions: [
        {
          ...none,
          type: 'expense',
          amountCents: 100_00,
          currency: 'USD',
          primaryAmountCents: 400_000_00,
          cardId: 'visa',
          occurredAt: at('2026-01-10T12:00:00Z'),
        },
        {
          ...none,
          type: 'income',
          amountCents: 150_00,
          currency: 'USD',
          primaryAmountCents: 750_000_00,
          cardId: 'visa',
          occurredAt: at('2026-01-20T12:00:00Z'),
        },
        {
          ...none,
          type: 'expense',
          amountCents: 10_00,
          currency: 'USD',
          primaryAmountCents: 60_000_00,
          cardId: 'visa',
          occurredAt: at('2026-02-10T12:00:00Z'),
        },
      ],
      adjustments: [
        { ...none, cardId: 'visa', currency: 'USD', deltaCents: 10_00, adjustedAt: at('2026-01-25T12:00:00Z') },
      ],
    }),
    at: at('2026-03-01T00:00:00Z'),
  };

  // −50 USD for −350,000 COP is still +7,000 per USD: the +10 USD adjustment adds 70,000.
  const january = computeBalancesAt({ ...point, at: at('2026-01-31T00:00:00Z') });
  assert.deepEqual(cardDebtOf(january, 'visa', 'USD'), { units: -40_00, basis: -280_000_00 });
  // The February charge adds its own 60,000 and never re-values the January adjustment.
  assert.deepEqual(cardDebtOf(computeBalancesAt(point), 'visa', 'USD'), { units: -30_00, basis: -220_000_00 });
});

test('an adjustment dated before the first debt in its currency adds units with no basis', () => {
  // The +50 USD is dated January 5; the first USD charge lands January 10. There is no rate at the
  // adjustment's instant, so those units stay out of the card's COP total, by design (627c642).
  const point: LedgerPoint = {
    ...ledger({
      transactions: [
        {
          ...none,
          type: 'expense',
          amountCents: 100_00,
          currency: 'USD',
          primaryAmountCents: 400_000_00,
          cardId: 'visa',
          occurredAt: at('2026-01-10T12:00:00Z'),
        },
      ],
      adjustments: [
        { ...none, cardId: 'visa', currency: 'USD', deltaCents: 50_00, adjustedAt: at('2026-01-05T12:00:00Z') },
      ],
    }),
    at: at('2026-02-01T00:00:00Z'),
  };
  assert.deepEqual(cardDebtOf(computeBalancesAt(point), 'visa', 'USD'), { units: 150_00, basis: 400_000_00 });
});

test('an observed foreign card debt rounds the basis difference exactly at large amounts', () => {
  const point = foreignDebtLedger({
    adjustments: [{ ...none, cardId: 'visa', currency: 'USD', observedBalanceCents: 1_000_000_001, deltaCents: 1 }],
  });
  Object.assign(point.transactions[0]!, { amountCents: 2_000_000_000, primaryAmountCents: 999_999_999_999_999 });
  assert.deepEqual(cardDebtOf(computeBalances(point), 'visa', 'USD'), {
    units: 1_000_000_001,
    basis: 500_000_000_499_999,
  });
});
