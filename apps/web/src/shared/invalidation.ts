import type { QueryClient } from '@tanstack/react-query';
import { queryKeys, type QueryRoot } from './query-keys.ts';

/**
 * Stale-time policy. Lists use the router default (30 s). Views the server derives from every
 * movement (design D1) are refreshed by the graph below on each write, so they may stay cached longer.
 */
export const INVALIDATION_DRIVEN_STALE_MS = 5 * 60 * 1000;

/** Roots the graph never refreshes: server configuration, not user data. */
export const NOT_INVALIDATED: readonly QueryRoot[] = [queryKeys.authConfig];

const k = queryKeys;
const spending = [k.forecast, k.categorySpending] as const;
/** Everything computed from movements: a movement, a transfer, a paid bill or a merge moves all of it. */
const money = [
  k.transactions,
  k.balances,
  k.transfers,
  k.recurringExpenses,
  k.budgets,
  k.cardCycles,
  k.categories,
  k.calendar,
  ...spending,
] as const;
const userData = Object.values(queryKeys).filter((root) => !NOT_INVALIDATED.includes(root));

/** What each kind of write makes stale. */
export const invalidationGraph = {
  spending,
  money,
  accounts: [k.accounts, ...money],
  categories: [k.categories],
  budgets: [k.budgets],
  /** A recorded statement moves the forecast and the calendar on its payment day (design D16). */
  cardStatements: [k.cardCycles, k.forecast, k.calendar],
  documents: [k.documents],
  expectedIncomes: [k.expectedIncomes, k.calendar, ...spending],
  savingsGoals: [k.savingsGoals],
  settings: [k.settings],
  webhooks: [k.webhooks],
  /** A movement or a transfer says whether its bank charge can go back to the inbox, which ends when its bank is removed. */
  bankSync: [k.bankSync, k.transactions, k.transfers],
  /** Every date the server returns is in the user's time zone; onboarding and the demo write a whole ledger. */
  allUserData: userData,
} satisfies Record<string, readonly QueryRoot[]>;

export type Change = keyof typeof invalidationGraph;

export function invalidateFor(queryClient: QueryClient, change: Change) {
  return Promise.all(invalidationGraph[change].map((root) => queryClient.invalidateQueries({ queryKey: [root] })));
}
