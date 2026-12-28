export type Frequency = 'weekly' | 'monthly' | 'yearly';

const daysInMonth = (year: number, monthIndex: number) => new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
const format = (year: number, monthIndex: number, day: number) =>
  `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/**
 * The due date after `current` (calendar dates, YYYY-MM-DD).
 * Monthly and yearly keep the day of `startsOn`, clamped to the month's last day,
 * so Jan 31 → Feb 28 → Mar 31 instead of drifting to the 28th.
 */
export function nextDueDate(startsOn: string, current: string, frequency: Frequency): string {
  const [year, month, day] = current.split('-').map(Number) as [number, number, number];
  if (frequency === 'weekly') {
    const next = new Date(Date.UTC(year, month - 1, day + 7));
    return format(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate());
  }
  const anchorDay = Number(startsOn.slice(8, 10));
  const step = frequency === 'monthly' ? 1 : 12;
  const target = new Date(Date.UTC(year, month - 1 + step, 1));
  const targetYear = target.getUTCFullYear();
  const targetMonth = target.getUTCMonth();
  return format(targetYear, targetMonth, Math.min(anchorDay, daysInMonth(targetYear, targetMonth)));
}

/** A recurring definition as far as its dates go. */
export type Schedule = { startsOn: string; nextDueOn: string; frequency: Frequency; active: boolean };

/**
 * The due date that waits again when what settled it (a payment or a skip) is undone, or null when
 * the schedule stays where it is. Only the last one settled goes back: with a later one settled,
 * going back would ask for that one twice.
 */
export const reopenedDueDate = (schedule: Schedule | null | undefined, settledOn: string | null): string | null =>
  schedule?.active && settledOn && nextDueDate(schedule.startsOn, settledOn, schedule.frequency) === schedule.nextDueOn
    ? settledOn
    : null;
