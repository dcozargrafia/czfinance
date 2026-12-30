/**
 * Which recorded transfer a line of a statement may be (#242). It only proposes: nothing joins without
 * the user's pick. Pure, so the rules test without D1.
 */

/** A line of a statement or of the inbox. */
export type TransferCharge = { type: 'income' | 'expense'; day: string; amountCents: number };

/** One side of a transfer, as the statement of its account shows it: an expense where the money left, an income where it arrived. */
export type TransferLeg = {
  /** Names the side when the user picks it. */
  key: string;
  type: 'income' | 'expense';
  /** What the bank may have written: the amount and, where the money left, the amount with its fee. */
  amounts: number[];
  /** The days a charge is measured against, the nearest one counting. */
  days: string[];
  /** The bank's line is already in it, and a side has only one. */
  taken: boolean;
};

export type TransferCandidate<Leg extends TransferLeg = TransferLeg> = { leg: Leg; suggested: boolean };

/** Days either side, as for a bill: a weekend plus a bank holiday. */
export const TRANSFER_WINDOW_DAYS = 3;

/**
 * Round amounts repeat within a week (50 to the savings, 50 at the supermarket), so a match further than
 * this is offered and never preselected.
 */
const SUGGESTED_DAYS = 1;

const dayGap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

const distance = (charge: TransferCharge, leg: TransferLeg) =>
  Math.min(...leg.days.map((day) => dayGap(charge.day, day)));

const fits = (charge: TransferCharge, leg: TransferLeg) =>
  !leg.taken &&
  leg.type === charge.type &&
  leg.amounts.includes(charge.amountCents) &&
  distance(charge, leg) <= TRANSFER_WINDOW_DAYS;

/**
 * The sides each charge may be, in the order of the charges. One is preselected only when the charge
 * fits no other, within a day, and no other charge is as near to it. `null` marks a row that is already recorded.
 */
export function matchTransfers<Leg extends TransferLeg>(
  charges: (TransferCharge | null)[],
  legs: Leg[],
): TransferCandidate<Leg>[][] {
  const possible = charges.map((charge) => (charge ? legs.filter((leg) => fits(charge, leg)) : []));
  const isNearest = (index: number, leg: Leg) =>
    charges.every(
      (other, at) =>
        at === index || !other || !possible[at]!.includes(leg) || distance(other, leg) > distance(charges[index]!, leg),
    );
  return possible.map((own, index) =>
    own.map((leg) => ({
      leg,
      suggested: own.length === 1 && distance(charges[index]!, leg) <= SUGGESTED_DAYS && isNearest(index, leg),
    })),
  );
}
