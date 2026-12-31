import { and, desc, eq, ne, notInArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { publicUrl } from '../../shared/public-url';
import { pushSubscription } from './push-subscription.schema';

/**
 * How many browsers one user keeps subscribed. Every push to the user calls each of them, and the
 * daily run sends to every due user, so the cap bounds the calls one user adds to it (#76).
 */
export const PUSH_DEVICE_LIMIT = 5;

export const savePushSubscriptionInput = z.object({
  endpoint: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((value) => publicUrl(value) !== null, 'The push endpoint must be a public https URL'),
  p256dh: z.string().min(1).max(200).describe('Base64url client public key from PushSubscription.getKey'),
  auth: z.string().min(1).max(100).describe('Base64url auth secret from PushSubscription.getKey'),
});

/**
 * The endpoint, not the user, identifies the browser: re-subscribing updates the keys.
 * The owner never changes: an endpoint registered by another account is refused, not taken.
 * Past `PUSH_DEVICE_LIMIT` the oldest subscriptions go, in the same batch as the save: an old one
 * is most likely a browser no longer used. A removed browser that is still used does not notice:
 * the shell skips the save while its stored fingerprint matches, so it gets pushes again only once
 * the user signs in again or turns notifications off and on there. The endpoint being saved always stays, even when
 * it is an old row re-subscribing.
 */
export async function savePushSubscription(db: Db, userId: string, input: z.infer<typeof savePushSubscriptionInput>) {
  const [existing] = await db
    .select({ userId: pushSubscription.userId })
    .from(pushSubscription)
    .where(eq(pushSubscription.endpoint, input.endpoint))
    .limit(1);
  if (existing && existing.userId !== userId) throw new AppError('push_subscription_owned', 409);
  const newestOthers = db
    .select({ id: pushSubscription.id })
    .from(pushSubscription)
    .where(and(eq(pushSubscription.userId, userId), ne(pushSubscription.endpoint, input.endpoint)))
    .orderBy(desc(pushSubscription.createdAt), desc(pushSubscription.id))
    .limit(PUSH_DEVICE_LIMIT - 1);
  await db.batch([
    db
      .insert(pushSubscription)
      .values({ userId, ...input })
      .onConflictDoUpdate({
        target: pushSubscription.endpoint,
        set: { p256dh: input.p256dh, auth: input.auth },
        // The row keeps its owner: the update only reaches a subscription of this account.
        setWhere: eq(pushSubscription.userId, userId),
      }),
    db
      .delete(pushSubscription)
      .where(
        and(
          eq(pushSubscription.userId, userId),
          ne(pushSubscription.endpoint, input.endpoint),
          notInArray(pushSubscription.id, newestOthers),
        ),
      ),
  ]);
  return input;
}
