/**
 * The monthly summary push (#60): when it is due, and what it says. Pure, so it tests without D1.
 */

import { todayIn } from '../../shared/dates.ts';
import { previousMonthOf, type CurrencySpending } from './category-spending.ts';

/**
 * The summary of the month before is due from day 1 to day 7 on the user's clock. Day 1 is the
 * aim; the rest of the week only catches up a run that failed or a cohort that was full.
 */
const LAST_DUE_DAY = 7;

// The furthest offsets an IANA timezone takes from UTC (Etc/GMT+12, Pacific/Kiritimati).
const OFFSET_HOURS = [-12, 14];

const dayOfMonth = (date: string) => Number(date.slice(8, 10));

/**
 * Whether some timezone is inside its due week at this instant. The daily run reads the summary
 * cohort, and plans its queries, only then: about eight days a month, the last day of a month
 * included, since UTC+11 and later already reach day 1 at the 13:17 UTC run.
 */
export const inSummaryWindow = (now: Date) =>
  OFFSET_HOURS.some((hours) => dayOfMonth(new Date(now.getTime() + hours * 3_600_000).toISOString()) <= LAST_DUE_DAY);

/** The month, YYYY-MM, whose summary is due today on the user's clock, or null outside the week. */
export function summaryMonthDue(timeZone: string, now: Date): string | null {
  const today = todayIn(timeZone, now);
  return dayOfMonth(today) <= LAST_DUE_DAY ? previousMonthOf(today.slice(0, 7)) : null;
}

export type MonthSummary = {
  currency: string;
  totalCents: number;
  previousTotalCents: number;
  /** The category that rose the most against the month before, or the largest when none rose. */
  highlight: { kind: 'riser' | 'top'; categoryId: string };
};

/**
 * What the push says about a month, from its spending by category: one currency, the primary one
 * when it spent (`categorySpending` puts it first), else the first that did. Null when the month
 * spent nothing or its refunds covered it all, and then no push goes out. A riser is the largest rise in money, not in percent:
 * a category going from 1 to 3 is not news.
 */
export function summarizeMonth(blocks: CurrencySpending[]): MonthSummary | null {
  const block = blocks.find((candidate) => candidate.totalCents > 0);
  if (!block) return null;
  const rises = block.categories
    .map((row) => ({ ...row, rise: row.amountCents - row.previousAmountCents }))
    .filter((row) => row.rise > 0 && row.amountCents > 0)
    .sort((a, b) => b.rise - a.rise);
  // `categories` comes largest first, and the total is positive, so the first one exists.
  const highlight = rises[0]
    ? { kind: 'riser' as const, categoryId: rises[0].categoryId }
    : { kind: 'top' as const, categoryId: block.categories[0]!.categoryId };
  return {
    currency: block.currency,
    totalCents: block.totalCents,
    previousTotalCents: block.previousTotalCents,
    highlight,
  };
}

/** The change against the month before, in whole percent, or null when that month spent nothing or got more back. */
export const monthChangePercent = ({ totalCents, previousTotalCents }: MonthSummary) =>
  previousTotalCents <= 0 ? null : Math.round(((totalCents - previousTotalCents) / previousTotalCents) * 100);

/** The newest month any timezone can be due for at this instant: the one before UTC+14's month. */
export const latestSummaryMonth = (now: Date) =>
  previousMonthOf(new Date(now.getTime() + OFFSET_HOURS[1]! * 3_600_000).toISOString().slice(0, 7));
