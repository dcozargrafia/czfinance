import type { IncomeFrequency } from './income-frequency';
import { addDays, incomeDatesIn, nextIncomeDate } from './next-income-date.ts';

/**
 * Which dates of an expected income are answered and which still wait (#247). The dates that arrived come
 * from the movements they became, so deleting one, or turning it into a transfer, opens its date again
 * with nothing to keep in step (design D1).
 */
export type IncomeSchedule = {
  frequency: IncomeFrequency;
  /** The date the occurrences are counted from. */
  anchorOn: string;
  /** Every occurrence up to this day is answered; null when none was. */
  settledOn: string | null;
  /** The occurrences a real income arrived for. */
  arrivedOn: string[];
};

/** The occurrences nobody answered between two calendar dates, both included. */
export function openDatesIn(schedule: IncomeSchedule, from: string, to: string): string[] {
  const { frequency, anchorOn, settledOn, arrivedOn } = schedule;
  const start = settledOn && settledOn >= from ? addDays(settledOn, 1) : from;
  return incomeDatesIn(frequency, anchorOn, start, to).filter((day) => !arrivedOn.includes(day));
}

/** The first occurrence that waits, past or to come; null when an irregular income is answered. */
export function firstOpenDate(schedule: IncomeSchedule): string | null {
  const { frequency, anchorOn, settledOn, arrivedOn } = schedule;
  if (frequency === 'irregular') return openDatesIn(schedule, anchorOn, anchorOn)[0] ?? null;
  let day = nextIncomeDate(frequency, anchorOn, settledOn ? addDays(settledOn, 1) : anchorOn);
  while (arrivedOn.includes(day)) day = nextIncomeDate(frequency, anchorOn, addDays(day, 1));
  return day;
}

/** The date it was expected on, when that day passed and nobody said what happened to it. */
export function lateSince(schedule: IncomeSchedule, today: string): string | null {
  const day = firstOpenDate(schedule);
  return day && day < today ? day : null;
}

/** The last occurrence answered, whichever way: a new date has to come after it. */
export const lastAnsweredOn = ({ settledOn, arrivedOn }: IncomeSchedule): string | null =>
  [settledOn, ...arrivedOn].reduce<string | null>((last, day) => (day && (!last || day > last) ? day : last), null);

/** The skip that can still be taken back: the last date the user said is not coming. */
export function undoableSkip(schedule: IncomeSchedule): string | null {
  const { frequency, anchorOn, settledOn, arrivedOn } = schedule;
  if (!settledOn || arrivedOn.includes(settledOn)) return null;
  return incomeDatesIn(frequency, anchorOn, settledOn, settledOn)[0] ?? null;
}

/** Whether unlinking the income of a date asks about it again; a later skip covers it already. */
export const canReopen = ({ settledOn }: IncomeSchedule, arrivedOn: string): boolean => (settledOn ?? '') < arrivedOn;

/**
 * What an expected income written with this date starts answered up to. A date in the past only says which
 * day it falls on, so it asks about nothing older than today; an irregular one has no other date to wait for.
 */
export const answeredFrom = (frequency: IncomeFrequency, nextOn: string, today: string): string | null =>
  nextOn < today && frequency !== 'irregular' ? addDays(today, -1) : null;
