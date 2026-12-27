import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../../test/ts-imports.ts';
import { at, ledger, none, transferBase } from './compute-balances.fixture.ts';
import type { SourceColumns } from '../accounts/source.ts';
import type { Balances, Ledger } from './compute-balances.ts';

const { computeBalancesAt, computeBalances, currentBalanceOf } = await import('./compute-balances.ts');
const { isOpening, workBackOpenings } = await import('./openings.ts');

const savings = { type: 'product', id: 'savings' } as const;
const wallet = { type: 'cash_wallet', id: 'wallet' } as const;
const visa = { type: 'card', id: 'visa' } as const;

const movement = (
  type: 'income' | 'expense',
  cents: number,
  day: string,
  source: Partial<Ledger['transactions'][number]> = { productId: 'savings' },
): Ledger['transactions'][number] => ({
  ...none,
  type,
  amountCents: cents,
  currency: 'COP',
  primaryAmountCents: null,
  occurredAt: at(day),
  ...source,
});
const observation = (
  cents: number,
  day: string,
  over: Partial<Ledger['adjustments'][number]> = {},
): Ledger['adjustments'][number] => ({
  ...none,
  productId: 'savings',
  currency: 'COP',
  observedBalanceCents: cents,
  deltaCents: cents,
  adjustedAt: at(day),
  ...over,
});
const heldAt = (from: Ledger, day: string, ref: Parameters<typeof currentBalanceOf>[1] = savings, currency = 'COP') =>
  currentBalanceOf(computeBalancesAt({ ...workBackOpenings(from), at: at(day) }), ref, currency);

const olderMonths = [movement('expense', 200, '2026-10-10'), movement('expense', 117, '2026-11-10')];

test('an adjustment without the opening mark leaves the ledger as it is', () => {
  const corrected = ledger({ transactions: olderMonths, adjustments: [observation(1000, '2026-12-15')] });
  assert.equal(workBackOpenings(corrected), corrected);
});

test('an adjustment after the opening keeps its date', () => {
  const book = ledger({
    transactions: olderMonths,
    adjustments: [observation(1000, '2026-12-15', { isOpening: true }), observation(900, '2026-12-20')],
  });
  assert.deepEqual(
    ['2026-09-30', '2026-11-30', '2026-12-19', '2026-12-21'].map((day) => heldAt(book, day)),
    [1317, 1000, 1000, 900],
  );
});

test('an older balance recorded after the opening is where the past works back from', () => {
  const book = ledger({
    transactions: olderMonths,
    adjustments: [observation(1000, '2026-12-15', { isOpening: true }), observation(1200, '2026-10-31')],
  });
  assert.deepEqual(
    ['2026-09-30', '2026-10-31', '2026-11-30', '2026-12-15'].map((day) => heldAt(book, day)),
    [1400, 1200, 1083, 1000],
  );
});

test('each balance works back from its own opening, a transfer between them included', () => {
  const book = ledger({
    transfers: [
      {
        ...transferBase,
        fromProductId: 'savings',
        toCashWalletId: 'wallet',
        sentAmountCents: 300,
        sentCurrency: 'COP',
        receivedAmountCents: 300,
        receivedCurrency: 'COP',
        sentAt: at('2026-10-10'),
        receivedAt: at('2026-10-10'),
      },
    ],
    adjustments: [
      observation(1000, '2026-11-15', { isOpening: true }),
      observation(500, '2026-12-15', { productId: null, cashWalletId: 'wallet', isOpening: true }),
    ],
  });
  assert.deepEqual([heldAt(book, '2026-09-30'), heldAt(book, '2026-09-30', wallet)], [1300, 200]);
  assert.deepEqual([heldAt(book, '2026-10-31'), heldAt(book, '2026-10-31', wallet)], [1000, 500]);
});

test('a foreign card debt works back with its cost, and the total after the opening is the same', () => {
  const usd = { productId: null, cardId: 'visa', currency: 'USD' };
  const book = ledger({
    transactions: [movement('expense', 40, '2026-10-10', { ...usd, primaryAmountCents: 160_000 })],
    adjustments: [observation(100, '2026-12-15', { ...usd, isOpening: true })],
  });
  const totalAt = (day: string) => computeBalancesAt({ ...workBackOpenings(book), at: at(day) }).creditCards[0]!;
  assert.equal(heldAt(book, '2026-09-30', visa, 'USD'), 60);
  assert.equal(totalAt('2026-09-30').totalCents, 240_000);
  assert.equal(totalAt('2026-12-16').totalCents, 400_000);
  assert.equal(computeBalances(book).creditCards[0]!.totalCents, 400_000);
});

const added = at('2026-12-01');
const opens = (from: Ledger, source: Partial<SourceColumns>, currency = 'COP') =>
  isOpening(from, { ...none, ...source, currency, adjustedAt: at('2026-12-15') }, added);

test('an opening is the first thing dated on its balance', () => {
  assert.equal(opens(ledger({}), { productId: 'savings' }), true);
  const future = ledger({ transactions: [movement('expense', 100, '2026-12-20')] });
  assert.equal(opens(future, { productId: 'savings' }), true);
  // Back to 0 is not the same as never used.
  const emptied = ledger({
    transactions: [movement('income', 100, '2026-12-02'), movement('expense', 100, '2026-12-03')],
  });
  assert.equal(opens(emptied, { productId: 'savings' }), false);
  assert.equal(opens(emptied, { cashWalletId: 'wallet' }), true);
  const debit = ledger({ transactions: [movement('expense', 100, '2026-12-02', { cardId: 'debit' })] });
  assert.equal(opens(debit, { productId: 'savings' }), false);
  const pesosDebt = ledger({ transactions: [movement('expense', 100, '2026-12-02', { cardId: 'visa' })] });
  assert.equal(opens(pesosDebt, { cardId: 'visa' }), false);
  assert.equal(opens(pesosDebt, { cardId: 'visa' }, 'USD'), true);
});

test('the first adjustment of a source that moved before it was added is its opening', () => {
  const older = [movement('expense', 100, '2026-10-01')];
  assert.equal(opens(ledger({ transactions: older }), { productId: 'savings' }), true);
  // The day it was added is not before it.
  assert.equal(
    opens(ledger({ transactions: [movement('expense', 1, '2026-12-01T12:00:00Z')] }), { productId: 'savings' }),
    false,
  );
  const debit = ledger({
    transactions: [movement('expense', 100, '2026-10-01', { productId: null, cardId: 'debit' })],
  });
  assert.equal(opens(debit, { productId: 'savings' }), true);
  const moved = ledger({
    transfers: [
      {
        ...transferBase,
        fromProductId: 'savings',
        toCashWalletId: 'wallet',
        sentAmountCents: 1,
        sentCurrency: 'COP',
        receivedAmountCents: 1,
        receivedCurrency: 'COP',
        sentAt: at('2026-10-01'),
        receivedAt: at('2026-10-01'),
      },
    ],
  });
  assert.equal(opens(moved, { productId: 'savings' }), true);
  assert.equal(opens(moved, { cashWalletId: 'wallet' }), true);
  // A second adjustment is a correction, whatever its date.
  for (const day of ['2026-12-10', '2026-12-20']) {
    const adjusted = ledger({ transactions: older, adjustments: [observation(5, day)] });
    assert.equal(opens(adjusted, { productId: 'savings' }), false);
  }
});

/** A repeatable sequence, so a failure names a seed that fails again. */
const randomFrom = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
};
const randomLedger = (seed: number): Ledger => {
  const next = randomFrom(seed);
  const dayOf = (n: number) => new Date(Date.UTC(2026, 0, 1 + n)).toISOString();
  const sources = [
    { productId: 'savings' },
    { productId: null, cashWalletId: 'wallet' },
    { productId: null, cardId: 'visa' },
    { productId: null, cardId: 'visa', currency: 'USD' },
  ];
  return ledger({
    transactions: Array.from({ length: 14 }, () => {
      const source = sources[next(4)]!;
      const cents = 1 + next(4);
      const primaryAmountCents = source.currency ? cents * (3_900 + next(300)) : null;
      return movement(next(2) ? 'income' : 'expense', cents, dayOf(next(100)), { ...source, primaryAmountCents });
    }),
    adjustments: sources.flatMap((source) => [
      observation(next(9), dayOf(50 + next(10)), { ...source, isOpening: true }),
      observation(next(9), dayOf(60 + next(40)), source),
    ]),
  });
};
// The currencies of a debt come in the order they first appear; only their figures matter here.
const comparable = (balances: Balances) => ({
  ...balances,
  creditCards: balances.creditCards.map((card) => ({
    ...card,
    debts: card.debts.toSorted((a, b) => a.currency.localeCompare(b.currency)),
  })),
});

test('from the last opening on, every balance and debt is the same to the cent', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const book = randomLedger(seed);
    const worked = workBackOpenings(book);
    for (const day of ['2026-03-02', '2026-03-20', '2026-04-30']) {
      assert.deepEqual(
        comparable(computeBalancesAt({ ...worked, at: at(day) })),
        comparable(computeBalancesAt({ ...book, at: at(day) })),
        `seed ${seed}, ${day}`,
      );
    }
  }
});
