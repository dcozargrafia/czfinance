/** The weeks the pace looks back on: two rents at most fall in them, far from half. */
export const PACE_WEEKS = 8;
/** With fewer, one rent could be the week in the middle, so there is no pace to tell yet. */
export const MIN_PACE_WEEKS = 3;

export type DayExpense = { day: string; amountCents: number };

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / DAY_MS;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

/**
 * What the user spends a day in a normal week: the median of the last complete weeks, divided by
 * seven and rounded down. The weeks count back from yesterday, because today is not over, and stop
 * at `firstDay`, the first day the user recorded an expense. A week that spent nothing counts as
 * zero. A median, not an average: a rent makes its own week large and leaves the middle one alone.
 * Null when there are too few weeks to tell.
 */
export const normalWeekPaceCents = (expenses: DayExpense[], firstDay: string | null, today: string): number | null => {
  const weekCount = firstDay ? Math.min(PACE_WEEKS, Math.floor(daysBetween(firstDay, today) / 7)) : 0;
  if (weekCount < MIN_PACE_WEEKS) return null;
  const weeks = Array<number>(weekCount).fill(0);
  for (const expense of expenses) {
    const week = Math.floor((daysBetween(expense.day, today) - 1) / 7);
    if (week >= 0 && week < weekCount) weeks[week]! += expense.amountCents;
  }
  return Math.floor(median(weeks) / 7);
};
