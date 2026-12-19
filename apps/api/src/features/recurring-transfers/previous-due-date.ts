import { nextDueDate, type Frequency } from '../recurring-expenses/next-due-date';

/**
 * The due date before `current` (calendar dates, YYYY-MM-DD), or undefined when `current` is the
 * first one or not on the schedule at all.
 *
 * It walks `nextDueDate` instead of repeating that module's month and clamping arithmetic, so the
 * two can never disagree: undoing a recognised transfer rewinds exactly the step it advanced.
 */
export function previousDueDate(startsOn: string, current: string, frequency: Frequency): string | undefined {
  let previous: string | undefined;
  let day = startsOn;
  while (day < current) {
    previous = day;
    day = nextDueDate(startsOn, day, frequency);
  }
  return day === current ? previous : undefined;
}
