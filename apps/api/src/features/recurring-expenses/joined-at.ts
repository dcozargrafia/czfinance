import { dayRangeIn } from '../../shared/day-range.ts';
import { todayIn } from '../../shared/dates.ts';
import { shiftDay } from './bill-match.ts';

/**
 * When an expense recorded by hand happened, once its bank charge joins it: on the bank's day, at the
 * instant of it nearest to the time the expense already had.
 *
 * The bank dates a charge by its day alone, so its time is the first instant of that day, and an
 * adjustment made earlier the same day would absorb an expense confirmed after it (D2). Kept that
 * near, the expense crosses an adjustment only when one was made between the bank's day and it.
 */
export function joinedAt(timeZone: string, recordedAt: Date, chargedAt: Date, now = new Date()): Date {
  const day = todayIn(timeZone, chargedAt);
  const { start, end } = dayRangeIn(timeZone, day, shiftDay(day, 1));
  // Never later than now: a movement dated ahead would leave the balance until then (#198).
  const latest = Math.min(end!.getTime() - 1, now.getTime());
  return new Date(Math.max(start!.getTime(), Math.min(recordedAt.getTime(), latest)));
}
