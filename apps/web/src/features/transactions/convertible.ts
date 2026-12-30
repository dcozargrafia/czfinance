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

const isCardPurchase = (movement: ConvertibleMovement) =>
  movement.source.type === 'card' && movement.type === 'expense';

/**
 * Whether a movement the user already registered can become a transfer (S6): not one a transfer
 * created (its fee or FX difference), not a purchase in instalments, not a recurring expense's, and
 * not a purchase with a card, which is debt taken on rather than money leaving an account. An income on
 * a card may be its payment (#244).
 */
export function convertible(movement: ConvertibleMovement): boolean {
  return (
    !movement.transferId && !movement.recurringExpenseId && !movement.installmentMonths && !isCardPurchase(movement)
  );
}

/** Why two movements cannot become one transfer, or null when they can. */
export type MergeProblem = 'count' | 'card_purchase' | 'not_convertible' | 'types' | 'amount' | 'currency';

/**
 * The rule for merging two movements (S1d, S4): exactly two, both convertible, one expense and one
 * income, the same amount and the same currency. A card's payment may leave in another currency than the
 * debt it settles, so there the two amounts are the two sides of the exchange (D7). The API refuses anything else; the button says
 * which rule is missing before the user tries.
 */
export function mergeProblem(movements: ConvertibleMovement[]): MergeProblem | null {
  if (movements.length !== 2) return 'count';
  const [first, second] = movements as [ConvertibleMovement, ConvertibleMovement];
  if (isCardPurchase(first) || isCardPurchase(second)) return 'card_purchase';
  if (!convertible(first) || !convertible(second)) return 'not_convertible';
  if (first.type === second.type) return 'types';
  const income = first.type === 'income' ? first : second;
  if (first.currency !== second.currency) return income.source.type === 'card' ? null : 'currency';
  return first.amount === second.amount ? null : 'amount';
}
