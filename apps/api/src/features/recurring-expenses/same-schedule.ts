import { and, eq, type AnyColumn } from 'drizzle-orm';
import type { Schedule } from './next-due-date';

/** Either table that keeps a schedule: recurring expenses or recurring transfers. */
type ScheduleTable = Record<'nextDueOn' | 'startsOn' | 'frequency', AnyColumn>;

/**
 * The guard of every write computed from a schedule read before: another device may have confirmed,
 * skipped or edited it since, and a date worked out from the old one would repeat or lose a due date.
 */
export const sameSchedule = (table: ScheduleTable, item: Omit<Schedule, 'active'>) =>
  and(eq(table.nextDueOn, item.nextDueOn), eq(table.startsOn, item.startsOn), eq(table.frequency, item.frequency));
