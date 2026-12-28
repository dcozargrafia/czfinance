import { AppError } from '../../shared/errors';
import { reopenedDueDate, type Schedule } from './next-due-date';

/** What a recurring row stores about its dates, in either table. */
export type StoredSchedule = Schedule & {
  skippedOn: string | null;
  notifiedOn: string | null;
  pushNotifiedOn: string | null;
};

export type SchedulePatch = Partial<Pick<Schedule, 'nextDueOn' | 'frequency'>>;

/** Whether an edit moves the dates; sending back the values it already has does not. */
export const changesSchedule = (item: StoredSchedule, patch: SchedulePatch) =>
  (patch.nextDueOn ?? item.nextDueOn) !== item.nextDueOn || (patch.frequency ?? item.frequency) !== item.frequency;

/**
 * The columns an edit of the due date or the frequency writes. `lastSettledOn` is the last due date
 * paid or skipped: the next one stays after it, or the same date would be asked for twice.
 */
export function editedSchedule(item: StoredSchedule, patch: SchedulePatch, lastSettledOn: string | null) {
  const nextDueOn = patch.nextDueOn ?? item.nextDueOn;
  const frequency = patch.frequency ?? item.frequency;
  if (lastSettledOn && nextDueOn <= lastSettledOn) throw new AppError('recurring_date_settled', 409);

  // `startsOn` gives the day of the month. A new date sets a new day. An untouched one keeps it (Feb 28
  // may stand for the 31st), except when leaving weekly, where that day never meant anything.
  const newAnchor = nextDueOn !== item.nextDueOn || (item.frequency === 'weekly' && frequency !== 'weekly');
  const startsOn = newAnchor ? nextDueOn : item.startsOn;
  const edited = { startsOn, nextDueOn, frequency };

  // A due date is announced while its stamp is earlier, so a stamp after the new date would silence it.
  // It goes back to the last settled date, not to null: undoing that one must not announce it again.
  const stamp = (announcedOn: string | null) => (announcedOn && announcedOn > nextDueOn ? lastSettledOn : announcedOn);
  // A skip that stops being undoable is forgotten, so a later edit cannot make it undoable again.
  const undoable = (schedule: Schedule) => reopenedDueDate(schedule, item.skippedOn) !== null;
  const keepsSkip = undoable(item) && undoable({ ...item, ...edited });
  return {
    ...edited,
    skippedOn: keepsSkip ? item.skippedOn : null,
    notifiedOn: stamp(item.notifiedOn),
    pushNotifiedOn: stamp(item.pushNotifiedOn),
  };
}

/** The later of the two dates that may be the last one settled. */
export const latestDate = (...dates: (string | null | undefined)[]) =>
  dates.reduce<string | null>((latest, date) => (date && (!latest || date > latest) ? date : latest), null);
