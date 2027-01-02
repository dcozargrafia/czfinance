// Which categories of the month need a look, and why. No imports, so `node --test` runs it as-is.
// Every comparison runs in integer cents, so the edges of the rule never drift.

type Spent = { categoryId: string; amount: number; average: number | null };
type Limit = { categoryId: string; currency: string; limit: number; left: number; close: boolean };

export type WatchReason =
  /** What is left of the limit; negative when it is gone. */
  | { kind: 'limit'; limit: number; left: number }
  /** How far the month is above the usual one. */
  | { kind: 'average'; average: number; above: number };

const toCents = (amount: number) => Math.round(amount * 100);

/** The least a category must exceed its average by in euros, so small amounts raise no warning. */
const EURO_MINIMUM_CENTS = 2000;

/**
 * Whether the excess is worth a warning. 20 means nothing in COP and there are no FX rates, so any
 * other currency asks for 1 % of what the user usually spends in it a month. With no usual spending
 * in it there is nothing to scale by, and every small purchase of a trip would raise a warning.
 */
const isWorthWarning = (aboveCents: number, currency: string, usualCents: number) =>
  currency === 'EUR' ? aboveCents >= EURO_MINIMUM_CENTS : usualCents > 0 && aboveCents * 100 >= usualCents;

function averageReason({ amount, average }: Spent, currency: string, usualCents: number): WatchReason | undefined {
  if (average === null) return undefined;
  const averageCents = toCents(average);
  const aboveCents = toCents(amount) - averageCents;
  // Money back never spends too much, even when the usual month got more of it.
  const isAbove =
    toCents(amount) > 0 && aboveCents * 5 > averageCents && isWorthWarning(aboveCents, currency, usualCents);
  return isAbove ? { kind: 'average', average, above: aboveCents / 100 } : undefined;
}

/** The API already decides when a limit is close (`close` stays true once it is exceeded). */
const limitReason = ({ limit, left, close }: Limit): WatchReason | undefined =>
  close ? { kind: 'limit', limit, left } : undefined;

/**
 * The categories of one currency that need a look, in the order they came. A category with a limit
 * in that currency follows the limit alone; one without follows its average.
 */
export function toWatch<Row extends Spent>(
  block: { currency: string; total: { average: number | null }; categories: Row[] },
  limits: Limit[],
): (Row & { reason: WatchReason })[] {
  const own = new Map(limits.filter((row) => row.currency === block.currency).map((row) => [row.categoryId, row]));
  const usualCents = toCents(block.total.average ?? 0);
  return block.categories.flatMap((row) => {
    const limit = own.get(row.categoryId);
    const reason = limit ? limitReason(limit) : averageReason(row, block.currency, usualCents);
    return reason ? [{ ...row, reason }] : [];
  });
}
