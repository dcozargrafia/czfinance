import { and, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { user } from '../auth/auth.schema';
import { notBanned } from '../auth/not-banned';
import type { PushConfig } from '../push/push-config';
import { pushSubscription } from '../push/push-subscription.schema';
import { deliverPush, type PushOutcome } from '../push/send-push';
import { userSettings } from '../settings/settings.schema';
import { bankConnection } from './bank-connection.schema';

/** The design's window: a consent inside its last seven days is announced, once. */
const REMINDER_WINDOW_MS = 7 * 86_400_000;

/**
 * The consents whose expiry is close enough to announce and was not announced yet. `reminded_for`
 * holds the expiry already announced, not a flag: a reconnect's new consent is announced again.
 */
function expiring(now: Date) {
  return and(
    eq(bankConnection.status, 'active'),
    gt(bankConnection.validUntil, now),
    lte(bankConnection.validUntil, new Date(now.getTime() + REMINDER_WINDOW_MS)),
    or(isNull(bankConnection.remindedFor), ne(bankConnection.remindedFor, bankConnection.validUntil)),
  );
}

/**
 * Whose turn it is today (S9): a user whose consent ends inside its last week and was not announced
 * yet, rotated daily like the other cohorts, so a batch smaller than the list still reaches
 * everyone before the seven days are over. The settings row comes with it because the reminder
 * speaks the user's language; a connection is only reachable through onboarding, which writes it.
 */
export async function expiringConsentCohort(db: Db, { day, size, now }: { day: number; size: number; now: Date }) {
  if (size < 1) return [];
  const count = sql`count(*) over ()`;
  const position = sql`row_number() over (order by ${bankConnection.userId}) - 1`;

  return db
    .select({ userId: bankConnection.userId, locale: userSettings.locale })
    .from(bankConnection)
    .innerJoin(userSettings, eq(userSettings.userId, bankConnection.userId))
    .innerJoin(user, eq(user.id, bankConnection.userId))
    .where(and(expiring(now), notBanned(now)))
    .groupBy(bankConnection.userId)
    .orderBy(sql`((${position}) - ${day * size} % ${count} + ${count}) % ${count}`)
    .limit(size);
}

/**
 * Announces the user's expiring consents, so they reconnect before the consent dies. `reminded_for`
 * is written before the push, so one expiry is announced once; a user with no push subscription is
 * skipped before anything is marked, so the reminder is still owed the day they turn push on.
 * Returns what the push did, or null when the user had no device and was not reminded.
 */
export async function remindExpiringConsents(
  db: Db,
  userId: string,
  locale: Locale,
  push: PushConfig,
  now = new Date(),
): Promise<PushOutcome | null> {
  const subscriptions = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId));
  if (subscriptions.length === 0) return null;
  await db
    .update(bankConnection)
    .set({ remindedFor: sql`${bankConnection.validUntil}` })
    .where(and(eq(bankConnection.userId, userId), expiring(now)));
  return deliverPush(db, userId, subscriptions, locale, push, 'bank_consent_expiring');
}
