/**
 * Settles part of a credit card's foreign-currency debt (design D7).
 * All amounts are cents; `paidPrimary` and the results are in the card's currency.
 *
 * - Covered units release their share of the outstanding cost basis (average cost).
 * - Units paid beyond the outstanding debt (a prepayment) are valued at the payment's own rate.
 * - difference > 0 is an FX loss (paid more than the purchase-day value); < 0 is a gain.
 */
export function settleForeignDebt(input: {
  outstandingUnits: number;
  outstandingBasis: number;
  paidUnits: number;
  paidPrimary: number;
}): { costBasis: number; difference: number } {
  const { outstandingUnits, outstandingBasis, paidUnits, paidPrimary } = input;
  const coveredUnits = Math.min(paidUnits, Math.max(outstandingUnits, 0));
  const coveredBasis = coveredUnits > 0 ? roundedShare(outstandingBasis, coveredUnits, outstandingUnits) : 0;
  const extraUnits = paidUnits - coveredUnits;
  const extraBasis = extraUnits > 0 ? roundedShare(paidPrimary, extraUnits, paidUnits) : 0;
  const costBasis = coveredBasis + extraBasis;
  return { costBasis, difference: paidPrimary - costBasis };
}
/** A proportional share in cents, rounded half-up without rounding the intermediate product. */
function roundedShare(cents: number, units: number, totalUnits: number): number {
  const numerator = BigInt(cents) * BigInt(units);
  const divisor = BigInt(totalUnits);
  const half = divisor / 2n;
  return Number((numerator < 0n ? numerator - half : numerator + half) / divisor);
}
