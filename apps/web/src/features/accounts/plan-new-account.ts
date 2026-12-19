/**
 * Resolves what creating an account must reuse or create. A previous attempt that already made the
 * bank or the bank account leaves it here, so a retry does not create it twice.
 */
export type PlanNewAccountInput = {
  /** The typed bank name, trimmed. */
  name: string;
  /** The bank the typed name already matches, if any. */
  matchedBankId?: string;
  /** The bank a previous attempt created. */
  createdBank?: { id: string; name: string };
  /** The selected existing bank account id, or the "new" sentinel. */
  accountChoice: string;
  /** The user chose to create the bank account instead of picking one. */
  creatingAccount: boolean;
  /** The bank account a previous attempt created. */
  createdAccount?: { id: string; bankId: string };
  openingBalance: number;
};

export type NewAccountPlan = {
  /** Reuse this bank; create the typed one when absent. */
  bankId?: string;
  /** Reuse this bank account; create one when absent. */
  accountId?: string;
  /** Record the opening balance as a balance adjustment. */
  adjustBalance: boolean;
};

/** A bank name matches without case or accent: "bancolombia" is "Bancolombia". */
export const sameName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

export function planNewAccount(input: PlanNewAccountInput): NewAccountPlan {
  const { name, matchedBankId, createdBank, accountChoice, creatingAccount, createdAccount, openingBalance } = input;
  const bankId = matchedBankId ?? (createdBank && sameName(createdBank.name, name) ? createdBank.id : undefined);
  // An account is only reused under the bank it was created in; a new bank has no account yet.
  const accountId = creatingAccount
    ? bankId && createdAccount?.bankId === bankId
      ? createdAccount.id
      : undefined
    : accountChoice;
  return { bankId, accountId, adjustBalance: openingBalance !== 0 };
}
