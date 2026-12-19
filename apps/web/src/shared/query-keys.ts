/**
 * The first segment of every query key. A feature builds its keys from these roots, and
 * `invalidation.ts` refreshes data by root, so a key spelled here can never drift from its refresh.
 */
export const queryKeys = {
  accounts: 'accounts',
  authConfig: 'auth-config',
  balances: 'balances',
  bankSync: 'bank-sync',
  budgets: 'budgets',
  categories: 'categories',
  categorySpending: 'category-spending',
  counterparties: 'counterparties',
  documents: 'documents',
  expectedIncomes: 'expected-incomes',
  forecast: 'forecast',
  importPreview: 'import-preview',
  recurringExpenses: 'recurring-expenses',
  safeToSpend: 'safe-to-spend',
  savingsGoals: 'savings-goals',
  settings: 'settings',
  transactions: 'transactions',
  transfers: 'transfers',
  webhooks: 'webhooks',
} as const;

export type QueryRoot = (typeof queryKeys)[keyof typeof queryKeys];
