import { sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { rateLimit } from './auth.schema.ts';

export type AttemptLimit = {
  max: number;
  /** One hour at most: Better Auth prunes the rows older than its own longest window. */
  windowMs: number;
};

/**
 * Counts one attempt under `key` in Better Auth's `rate_limit` table, and says whether it is allowed.
 * One statement: concurrent requests serialize on the row, so no burst can pass more than the cap, and
 * the upsert cannot race an insert. A refused attempt leaves the row alone, so asking again and again
 * never extends the wait. A counted one does move the window: attempts add up until a whole window
 * passes with none, and the wait runs from the last one counted.
 */
export async function countAttempt(db: Db, key: string, { max, windowMs }: AttemptLimit): Promise<boolean> {
  const now = Date.now();
  const windowStart = now - windowMs;
  const attempt = await db
    .insert(rateLimit)
    .values({ id: crypto.randomUUID(), key, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: rateLimit.key,
      set: {
        count: sql<number>`case when ${rateLimit.lastRequest} <= ${windowStart} then 1 else ${rateLimit.count} + 1 end`,
        lastRequest: now,
      },
      setWhere: sql`${rateLimit.lastRequest} <= ${windowStart} or ${rateLimit.count} < ${max}`,
    })
    .returning({ count: rateLimit.count })
    .get();
  return attempt !== undefined;
}
