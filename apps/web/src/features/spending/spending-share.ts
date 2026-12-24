// Pure rules for a category's share of its currency total. No imports, so `node --test` runs it as-is.

/** The row's share of the currency's total, as a whole percent; a zero total has no share. */
export function spendingShare(amount: number, total: number): number {
  const totalCents = Math.round(total * 100);
  if (totalCents <= 0) return 0;
  return Math.round((Math.round(amount * 100) / totalCents) * 100);
}

/** A real expense whose share rounds to zero: the page says "<1 %" instead of a misleading 0 %. */
export const belowOnePercent = (amount: number, total: number): boolean =>
  Math.round(amount * 100) > 0 && spendingShare(amount, total) === 0;
