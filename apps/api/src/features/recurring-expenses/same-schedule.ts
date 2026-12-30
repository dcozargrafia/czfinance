import { and, eq, sql, type AnyColumn } from 'drizzle-orm';
import { failedWith } from '../../shared/errors';
import type { Schedule } from './next-due-date';

/** Either table that keeps a schedule: recurring expenses or recurring transfers. */
type ScheduleTable = Record<'nextDueOn' | 'startsOn' | 'frequency', AnyColumn>;

/**
 * The guard of every write computed from a schedule read before: another device may have confirmed,
 * skipped or edited it since, and a date worked out from the old one would repeat or lose a due date.
 */
export const sameSchedule = (table: ScheduleTable, item: Omit<Schedule, 'active'>) =>
  and(eq(table.nextDueOn, item.nextDueOn), eq(table.startsOn, item.startsOn), eq(table.frequency, item.frequency));

/**
 * The next due date, for a batch that also records what paid the current one. When somebody moved or
 * edited the schedule first the CASE is null, which the column refuses, so the whole batch fails and
 * no movement is left without its date: an UPDATE that matched no row would let the rest through.
 */
export const guardedDueDate = (table: ScheduleTable, item: Omit<Schedule, 'active'>, next: string) =>
  sql`case when ${sameSchedule(table, item)} then ${next} end`;

/** Whether a batch failed because the schedule had moved. */
export const isScheduleGuard = (error: unknown) =>
  failedWith(error, /NOT NULL constraint failed: recurring_(expense|transfer)\.next_due_on/);
