import type { Ledger } from './compute-balances.ts';

// Source columns plus the date each movement row carries; only computeBalancesAt reads the date.
export const none = {
  productId: null,
  cashWalletId: null,
  cardId: null,
  occurredAt: new Date(),
  adjustedAt: new Date(),
};
export const at = (iso: string) => new Date(iso);
export const transferBase = {
  fromProductId: null,
  fromCashWalletId: null,
  toProductId: null,
  toCashWalletId: null,
  toCardId: null,
  costBasisCents: null,
  sentAt: new Date(),
  receivedAt: new Date(),
};

export const ledger = (overrides: Partial<Ledger>): Ledger => ({
  products: [
    { id: 'savings', name: 'Savings', bankName: 'Bank A', currency: 'COP', annualRateBps: 900, yieldPayout: 'monthly' },
    { id: 'other', name: 'Other', bankName: 'Bank B', currency: 'COP', annualRateBps: null, yieldPayout: null },
  ],
  cashWallets: [{ id: 'wallet', name: 'Wallet', currency: 'COP' }],
  cards: [
    { id: 'debit', name: 'Debit', kind: 'debit', productId: 'savings', currency: 'COP', creditLimitCents: null },
    { id: 'visa', name: 'Visa', kind: 'credit', productId: 'savings', currency: 'COP', creditLimitCents: 1_000_000_00 },
  ],
  transactions: [],
  transfers: [],
  adjustments: [],
  ...overrides,
});
