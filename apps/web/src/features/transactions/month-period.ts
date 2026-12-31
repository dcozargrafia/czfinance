import { dayAfter } from '../../shared/periods.ts';

/** The last day of a YYYY-MM month; UTC math, so the device's timezone does not count. */
export function lastDayOf(month: string) {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
}

/** The month that `to` closes, when it is the last day of one. */
export const monthEndingOn = (to: string) => (to && dayAfter(to).endsWith('-01') ? to.slice(0, 7) : undefined);

/**
 * The dates that take the list to a month: that one and everything before it. This month is the newest
 * end of the list, so it sets no end date, which would hide the movements dated later on. A start date
 * after the month would leave the list empty, so it goes.
 */
export function periodUpTo(month: string, thisMonth: string, from: string) {
  const to = month >= thisMonth ? undefined : lastDayOf(month);
  return to && from > to ? { to, from: undefined } : { to };
}

/** The months on offer go from the first movement to this month; one not known yet closes nothing. */
export const isMonthOffered = (month: string, firstDay: string | undefined, thisMonth: string) =>
  month <= thisMonth && (firstDay === undefined || month >= firstDay.slice(0, 7) || month === thisMonth);
