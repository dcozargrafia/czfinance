import { normalize } from '../transactions/suggest-key.ts';
import { isSimilarAmount } from './detect-subscriptions.ts';
import { nextDueDate, type Frequency } from './next-due-date.ts';

/**
 * Which recurring expense a bank charge may be (#171). It only proposes: a bill is never settled
 * without the user seeing it (design D11). Pure, so the rules test without D1.
 */

/** A charge of a statement or of the inbox; `text` is everything the bank wrote about it. */
export type BillCharge = { day: string; amountCents: number; text: string };

/** An expense already recorded from a bill. `fromStatement`: the bank's charge is already in it. */
export type BillMovement = { id: string; day: string; amountCents: number; fromStatement: boolean };

export type Bill = {
  id: string;
  name: string;
  amountCents: number;
  startsOn: string;
  nextDueOn: string;
  frequency: Frequency;
  /** Its next due dates can be paid from this source: a stopped bill, or one of another account, cannot. */
  payable: boolean;
  movements: BillMovement[];
};

/** What a charge may be: the payment of a due date, or an expense already recorded. */
export type BillTarget = {
  /** Names the target when the user picks it; it goes stale when the bill or the movement changes. */
  key: string;
  bill: Bill;
  dueOn: string | null;
  movement: BillMovement | null;
  amountCents: number;
  /** The days a charge is measured against, the nearest one counting. */
  days: string[];
};

export type BillCandidate = BillTarget & { suggested: boolean };

/**
 * Days either side, as for recurring transfers: a weekend plus a bank holiday. Two due dates of a
 * weekly bill are seven days apart, so no charge ever reaches both.
 */
export const BILL_WINDOW_DAYS = 3;

const DAY_MS = 86_400_000;
const dayGap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS;

export const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const distance = (charge: BillCharge, target: BillTarget) =>
  Math.min(...target.days.map((day) => dayGap(charge.day, day)));

/** Whole words, so "Luz" is not found inside "Andaluza". */
const words = (text: string) =>
  ` ${normalize(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

const namesBill = (charge: BillCharge, bill: Bill) => {
  const name = words(bill.name);
  return name.trim() !== '' && words(charge.text).includes(name);
};

/** The last due date up to `limit`, or undefined when the bill starts later. */
function lastDueDate(bill: Bill, limit: string): string | undefined {
  let last: string | undefined;
  for (let day = bill.startsOn; day <= limit; day = nextDueDate(bill.startsOn, day, bill.frequency)) last = day;
  return last;
}

/**
 * The expenses recorded by hand that a charge may be. A bill confirmed late carries the day of the
 * confirmation, so the due date it paid counts too. That date is not stored: the newest movement
 * paid the last due date before it, and each older one a due date before that.
 */
function recordedTargets(bill: Bill): BillTarget[] {
  let limit: string | undefined;
  return [...bill.movements]
    .sort((a, b) => b.day.localeCompare(a.day))
    .flatMap((movement) => {
      const reach = shiftDay(movement.day, BILL_WINDOW_DAYS);
      const paid = lastDueDate(bill, limit !== undefined && limit < reach ? limit : reach);
      if (paid) limit = shiftDay(paid, -1);
      if (movement.fromStatement) return [];
      return [
        {
          key: `movement:${movement.id}`,
          bill,
          dueOn: null,
          movement,
          amountCents: movement.amountCents,
          days: paid ? [movement.day, paid] : [movement.day],
        },
      ];
    });
}

/** Every due date still unpaid up to `limit`: a statement of three months can pay three. */
function dueTargets(bill: Bill, limit: string): BillTarget[] {
  const targets: BillTarget[] = [];
  if (!bill.payable) return targets;
  for (let day = bill.nextDueOn; day <= limit; day = nextDueDate(bill.startsOn, day, bill.frequency))
    targets.push({
      key: `due:${bill.id}:${day}`,
      bill,
      dueOn: day,
      movement: null,
      amountCents: bill.amountCents,
      days: [day],
    });
  return targets;
}

/**
 * How sure a match is: the exact amount first, then the bill's name in the bank's text. 0 is a
 * similar amount alone, which is shown and never preselected.
 */
const strength = (charge: BillCharge, target: BillTarget) =>
  (charge.amountCents === target.amountCents ? 2 : 0) + (namesBill(charge, target.bill) ? 1 : 0);

/**
 * The target to preselect: the strongest, then the nearest in days. Two bills equally strong are a
 * guess, so none is.
 */
function bestTarget(charge: BillCharge, targets: BillTarget[]): BillTarget | undefined {
  const strongest = Math.max(0, ...targets.map((target) => strength(charge, target)));
  if (strongest === 0) return undefined;
  const best = targets
    .filter((target) => strength(charge, target) === strongest)
    .sort((a, b) => distance(charge, a) - distance(charge, b));
  return new Set(best.map((target) => target.bill.id)).size === 1 ? best[0] : undefined;
}

/**
 * The bills each charge may be, in the order of the charges, with at most one preselected. A target
 * is preselected for one charge only: a due date has one payment. `null` marks a row that cannot
 * pay a bill (an income, or a movement already recorded).
 */
export function matchBills(charges: (BillCharge | null)[], bills: Bill[]): BillCandidate[][] {
  const lastDay = charges.reduce((last, charge) => (charge && charge.day > last ? charge.day : last), '');
  if (!lastDay) return charges.map(() => []);
  const targets = bills.flatMap((bill) => [
    ...recordedTargets(bill),
    ...dueTargets(bill, shiftDay(lastDay, BILL_WINDOW_DAYS)),
  ]);
  const possible = charges.map((charge) =>
    charge
      ? targets.filter(
          (target) =>
            distance(charge, target) <= BILL_WINDOW_DAYS && isSimilarAmount(charge.amountCents, target.amountCents),
        )
      : [],
  );

  // The surest charge picks first, so a lookalike earlier in the statement never takes its bill.
  const order = charges
    .flatMap((charge, index) => {
      const own = possible[index]!;
      if (!charge || own.length === 0) return [];
      const top = Math.max(...own.map((target) => strength(charge, target)));
      const near = Math.min(...own.map((target) => distance(charge, target)));
      return [{ charge, index, top, near }];
    })
    .sort((a, b) => b.top - a.top || a.near - b.near || a.index - b.index);
  const suggested = new Map<number, BillTarget>();
  const taken = new Set<string>();
  for (const { charge, index } of order) {
    const best = bestTarget(
      charge,
      possible[index]!.filter((target) => !taken.has(target.key)),
    );
    if (!best) continue;
    suggested.set(index, best);
    taken.add(best.key);
  }
  // Paying a due date while an earlier one waits would skip that one unseen, so it is not proposed.
  const inOrder = (target: BillTarget) =>
    target.dueOn === null || dueTargets(target.bill, target.dueOn).every((due) => taken.has(due.key));

  return possible.map((own, index) => {
    const pick = suggested.get(index);
    return own.map((target) => ({ ...target, suggested: target === pick && inOrder(target) }));
  });
}
