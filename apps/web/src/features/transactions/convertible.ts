/** What the conversion rules read of a movement, so any movement the API lists can be passed in. */
export type ConvertibleMovement = {
  type: 'expense' | 'income';
  amount: number;
  currency: string;
  installmentMonths: number | null;
  transferId: string | null;
  recurringExpenseId: string | null;
  source: { type: 'product' | 'cash_wallet' | 'card' };
};

/**
 * Whether a movement the user already registered can become a transfer (S6): not one a transfer
 * created (its fee or FX difference), not a purchase in instalments, not a recurring expense's, and
 * not a card charge, which is debt taken on rather than money leaving an account.
 */
export function convertible(movement: ConvertibleMovement): boolean {
  return (
    !movement.transferId &&
    !movement.recurringExpenseId &&
    !movement.installmentMonths &&
    movement.source.type !== 'card'
  );
}

/** Why two movements cannot become one transfer, or null when they can. */
export type MergeProblem = 'count' | 'not_convertible' | 'types' | 'amount' | 'currency';

/**
 * The rule for merging two movements (S1d, S4): exactly two, both convertible, one expense and one
 * income, the same amount and the same currency. The API refuses anything else; the button says
 * which rule is missing before the user tries.
 */
export function mergeProblem(movements: ConvertibleMovement[]): MergeProblem | null {
  if (movements.length !== 2) return 'count';
  const [first, second] = movements as [ConvertibleMovement, ConvertibleMovement];
  if (!convertible(first) || !convertible(second)) return 'not_convertible';
  if (first.type === second.type) return 'types';
  if (first.amount !== second.amount) return 'amount';
  if (first.currency !== second.currency) return 'currency';
  return null;
}
