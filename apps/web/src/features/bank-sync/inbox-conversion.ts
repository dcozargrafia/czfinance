/** What the inbox conversion rules read of a waiting row, with the account it came from. */
export type ConvertibleRow = {
  id: string;
  type: 'income' | 'expense';
  amountCents: number;
  currency: string;
  /** The account the row came from: two halves of one transfer are on two different ones. */
  linkId: string;
  /** The product the account is mapped to, so the transfer has somewhere to be booked. */
  productId: string | null;
  /** The movement is already recorded on that account: converting it would count it twice. */
  duplicate: boolean;
};

/** Why "Convert to a transfer" is still off: the rule the ticked rows miss. */
export type ConvertProblem = 'count' | 'unmapped' | 'duplicate';

/**
 * The rule for converting rows on their own (S1a): exactly one, on an account mapped to a product,
 * and not a movement the user already has — converting that one would leave the recorded movement
 * in the ledger and count the same money again as a transfer (D3, S8). The other side is picked in
 * the sheet, so nothing about it is checked before it opens.
 */
export function convertProblem(rows: ConvertibleRow[]): ConvertProblem | null {
  if (rows.length !== 1) return 'count';
  if (!rows[0]!.productId) return 'unmapped';
  if (rows[0]!.duplicate) return 'duplicate';
  return null;
}

/** Why "Pair into one transfer" is still off: the rule the two ticked rows miss. */
export type PairProblem = 'count' | 'unmapped' | 'types' | 'amount' | 'currency' | 'same_account' | 'duplicate';

/**
 * The rule for pairing two rows by hand (S1b, S4): exactly two, on two mapped accounts, one expense
 * and one income, the same amount and the same currency, neither of them already recorded (D3, S8).
 * How far apart their days are is not checked — that window belongs to the suggestion — but the API
 * refuses every other rule the same way.
 */
export function pairProblem(rows: ConvertibleRow[]): PairProblem | null {
  if (rows.length !== 2) return 'count';
  const [first, second] = rows as [ConvertibleRow, ConvertibleRow];
  if (first.type === second.type) return 'types';
  if (first.amountCents !== second.amountCents) return 'amount';
  if (first.currency !== second.currency) return 'currency';
  if (first.linkId === second.linkId) return 'same_account';
  if (!first.productId || !second.productId) return 'unmapped';
  if (first.duplicate || second.duplicate) return 'duplicate';
  return null;
}
