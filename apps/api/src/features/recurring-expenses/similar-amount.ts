/** Amount tolerance: 15% of the usual amount, with a 50-cent floor for cheap charges. */
const TOLERANCE_RATE = 0.15;
const TOLERANCE_FLOOR_CENTS = 50;

/** Whether a charge is close enough to what a bill usually costs: electricity never repeats to the cent. */
export const isSimilarAmount = (amountCents: number, usualCents: number) =>
  Math.abs(amountCents - usualCents) <= Math.max(TOLERANCE_FLOOR_CENTS, Math.round(usualCents * TOLERANCE_RATE));
