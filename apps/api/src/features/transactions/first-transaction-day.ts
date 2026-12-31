import { asc, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { requireSettings } from '../settings/get-settings';
import { transaction } from './transaction.schema';

/** The user's calendar day of their oldest movement, whatever the filters: null when there is none. */
export async function firstTransactionDay(db: Db, userId: string): Promise<{ day: string | null }> {
  const { timezone } = await requireSettings(db, userId);
  const [first] = await db
    .select({ occurredAt: transaction.occurredAt })
    .from(transaction)
    .where(eq(transaction.userId, userId))
    .orderBy(asc(transaction.occurredAt))
    .limit(1);
  return { day: first ? todayIn(timezone, first.occurredAt) : null };
}
