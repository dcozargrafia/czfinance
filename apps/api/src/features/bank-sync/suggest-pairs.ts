/** One pending inbox row, as the transfer suggestion sees it: what it is, how much, where and when. */
export type PairRow = {
  id: string;
  type: 'income' | 'expense';
  amountCents: number;
  currency: string;
  bookedOn: string;
  linkId: string;
};

export type SuggestedPair = { expenseRowId: string; incomeRowId: string };

/** A transfer can reach the other account the next day, never later (S6). */
const PAIR_MAX_DAYS = 1;

const daysApart = (day: string, other: string) => Math.abs(Date.parse(day) - Date.parse(other)) / 86_400_000;

/**
 * The rules a pair meets apart from how far apart the two bookings are (S6, design D3): opposite
 * types, the same amount in cents and the same currency, two different accounts. A cross-currency
 * transfer never qualifies, because the app has no exchange rate to check it with.
 */
export function isPairShape(expense: PairRow, income: PairRow): boolean {
  return (
    expense.type === 'expense' &&
    income.type === 'income' &&
    expense.amountCents === income.amountCents &&
    expense.currency === income.currency &&
    expense.linkId !== income.linkId
  );
}

/**
 * Whether an expense and an income are the two halves of one transfer between the user's own
 * accounts (S6, design D3): the pair's shape, booked within a day of each other. A pair the user
 * makes by hand drops only that window (S1b).
 */
export function isSuggestedPair(expense: PairRow, income: PairRow): boolean {
  return isPairShape(expense, income) && daysApart(expense.bookedOn, income.bookedOn) <= PAIR_MAX_DAYS;
}

/**
 * The transfers the inbox may suggest, one pair per movement: each expense takes the first income
 * that matches it and no row is offered twice (S6). A suggestion, never a booking: the user accepts
 * the pair or splits it into two rows.
 */
export function suggestPairs(rows: PairRow[]): SuggestedPair[] {
  const incomes = rows.filter((row) => row.type === 'income');
  const taken = new Set<string>();
  const pairs: SuggestedPair[] = [];
  for (const expense of rows.filter((row) => row.type === 'expense')) {
    const income = incomes.find((candidate) => !taken.has(candidate.id) && isSuggestedPair(expense, candidate));
    if (!income) continue;
    taken.add(income.id);
    pairs.push({ expenseRowId: expense.id, incomeRowId: income.id });
  }
  return pairs;
}
