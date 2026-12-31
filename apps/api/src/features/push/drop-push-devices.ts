import { eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { pushSubscription } from './push-subscription.schema.ts';

/** Stops the pushes to every device of the user. One still signed in subscribes again by itself. */
export async function dropPushDevices(db: Db, userId: string) {
  await db.delete(pushSubscription).where(eq(pushSubscription.userId, userId));
}
