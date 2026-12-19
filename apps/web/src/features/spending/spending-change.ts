// Pure rules for the category spending page: a row's share of its currency total and its change
// against the previous month. No imports, so `node --test` runs it as-is.

export type SpendingChange =
  { kind: 'new' } | { kind: 'equal' } | { kind: 'up'; percent: number } | { kind: 'down'; percent: number };

/** A category with no spending the month before is new; the same amount is equal. */
export function spendingChange(current: number, previous: number): SpendingChange {
  const currentCents = Math.round(current * 100);
  const previousCents = Math.round(previous * 100);
  if (previousCents === 0) return currentCents === 0 ? { kind: 'equal' } : { kind: 'new' };
  if (currentCents === previousCents) return { kind: 'equal' };
  const percent = Math.round((Math.abs(currentCents - previousCents) / previousCents) * 100);
  if (percent === 0) return { kind: 'equal' };
  return currentCents > previousCents ? { kind: 'up', percent } : { kind: 'down', percent };
}

/** The row's share of the currency's total, as a whole percent; a zero total has no share. */
export function spendingShare(amount: number, total: number): number {
  const totalCents = Math.round(total * 100);
  if (totalCents <= 0) return 0;
  return Math.round((Math.round(amount * 100) / totalCents) * 100);
}

/** A real expense whose share rounds to zero: the page says "<1 %" instead of a misleading 0 %. */
export const belowOnePercent = (amount: number, total: number): boolean =>
  Math.round(amount * 100) > 0 && spendingShare(amount, total) === 0;
