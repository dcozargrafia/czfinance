import { isSimilarAmount } from '../recurring-expenses/similar-amount.ts';
import { namedIn } from '../transactions/named-in.ts';
import { openDatesIn, type IncomeSchedule } from './income-schedule.ts';
import { addDays } from './next-income-date.ts';

/**
 * Which expected income a real one is the arrival of (#247). Pure, so the rules test without D1. It
 * settles without asking, so it answers only when it is clear; the user picks in the other cases.
 */

/** A real income; `text` is everything written about it. */
export type Arrival = { day: string; amountCents: number; currency: string; text: string };

export type AwaitedIncome = IncomeSchedule & { id: string; name: string; currency: string; amountCents: number };

export type IncomeMatch = { income: AwaitedIncome; dueOn: string };

/** Days after its date an income is still that one: a weekend, a bank holiday and a slow payer. */
const LATE_DAYS = 7;
/** Days before it. Fewer when the next one is close, so an income never reaches the wrong date. */
const EARLY_DAYS = { weekly: 3, biweekly: 3, monthly: 7, irregular: 7 } as const;

const DAY_MS = 86_400_000;
const dayGap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS;

/** The amount to the cent, or the name in the text with an amount that is close. */
const looksLike = (arrival: Arrival, income: AwaitedIncome) =>
  arrival.amountCents === income.amountCents ||
  (namedIn(arrival.text, income.name) && isSimilarAmount(arrival.amountCents, income.amountCents));

const nearestDate = (arrival: Arrival, income: AwaitedIncome): string | undefined =>
  openDatesIn(income, addDays(arrival.day, -LATE_DAYS), addDays(arrival.day, EARLY_DAYS[income.frequency])).sort(
    (a, b) => dayGap(arrival.day, a) - dayGap(arrival.day, b),
  )[0];

/** The one expected income it can be. Two of them are a guess, so it is none. */
function matchOf(arrival: Arrival, incomes: AwaitedIncome[]): IncomeMatch | null {
  const matches = incomes.flatMap((income) => {
    if (income.currency !== arrival.currency || !looksLike(arrival, income)) return [];
    const dueOn = nearestDate(arrival, income);
    return dueOn ? [{ income, dueOn }] : [];
  });
  return matches.length === 1 ? matches[0]! : null;
}

/**
 * The date each income is the arrival of, in the order they came; null for the ones that are none. A
 * date takes one income: of two in the same batch, the exact amount wins, then the nearest day.
 */
export function matchArrivals(arrivals: (Arrival | null)[], incomes: AwaitedIncome[]): (IncomeMatch | null)[] {
  const matches = arrivals.map((arrival) => arrival && matchOf(arrival, incomes));
  const taken = new Set<string>();
  const kept = new Set<number>();
  matches
    .flatMap((match, index) => {
      const arrival = arrivals[index];
      if (!match || !arrival) return [];
      const exact = arrival.amountCents === match.income.amountCents;
      return [{ index, key: `${match.income.id}:${match.dueOn}`, exact, gap: dayGap(arrival.day, match.dueOn) }];
    })
    .sort((a, b) => Number(b.exact) - Number(a.exact) || a.gap - b.gap || a.index - b.index)
    .forEach(({ index, key }) => {
      if (taken.has(key)) return;
      taken.add(key);
      kept.add(index);
    });
  return matches.map((match, index) => (kept.has(index) ? match : null));
}
