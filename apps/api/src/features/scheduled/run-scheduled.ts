import { and, eq, gt, inArray, isNull, lt, notExists, or, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Db } from '../../db'
import { log } from '../../shared/log'
import { session, user } from '../auth/auth.schema'
import { expiringConsentCohort, remindExpiringConsents } from '../bank-sync/remind-expiring-consents'
import { bankSyncSecret } from '../bank-sync/save-credentials'
import { bankSyncCohort, syncBankAccounts } from '../bank-sync/sync-bank-accounts'
import { guestOwnedTables } from '../demo/move-guest-data'
import type { PushConfig } from '../push/push-config'
import { pushSubscription } from '../push/push-subscription.schema'
import { userSettings } from '../settings/settings.schema'
import { checkDueBills } from '../webhooks/check-due-bills'
import { webhook } from '../webhooks/webhook.schema'
import { guestCutoff } from './guest-retention'

/**
 * D1 allows 50 queries per invocation, and this run plans them in full: guest cleanup is one
 * `db.batch()` call, which D1 counts as one query against the per-invocation limit however many
 * statements it carries (https://developers.cloudflare.com/d1/platform/limits/#batch-limits), each
 * of the three jobs reads its cohort with one query, a due check costs up to four: the scan of both
 * due tables, one `db.batch()` that reads the hooks and the push subscriptions, the dead-device
 * delete inside `deliverPush` (one statement however many endpoints answered gone), and one
 * `db.batch()` that writes both tables' `notified_on` and `push_notified_on` stamps. A bank sync
 * costs three (one account read that carries the credential, one insert for every movement it
 * found, one update for every window it moves), and an expiry reminder three (the subscription
 * read, the `reminded_for` write, and one delete that removes every endpoint that answered gone,
 * however many). What is left is shared: the bill reminders keep two thirds, because they serve
 * every user who asked for one, and the rest goes to the daily sync and the expiry reminder, which
 * keeps at least one slot: a reminder only reaches a consent inside its last week, and a floor of
 * zero would switch the reminder off instead of shrinking it.
 */
const QUERY_BUDGET = 50
const GUEST_CLEANUP_QUERIES = 1
const COHORT_READ_QUERIES = 3
// Four in the worst case: the due scan, one batch reading hooks and push subscriptions, the
// dead-device delete in deliverPush, and one batch stamping both tables' two columns.
const BILL_QUERIES_PER_USER = 4
const BANK_QUERIES_PER_USER = 3
const EXPIRY_QUERIES_PER_USER = 3
const SHARED_QUERIES = QUERY_BUDGET - GUEST_CLEANUP_QUERIES - COHORT_READ_QUERIES

// The cohorts are independent of guestOwnedTables: the cleanup batch always costs one query.
const REMINDER_BATCH_SIZE = Math.floor((SHARED_QUERIES * 2) / 3 / BILL_QUERIES_PER_USER)
const REST_QUERIES = SHARED_QUERIES - REMINDER_BATCH_SIZE * BILL_QUERIES_PER_USER
// At least one slot: a floor of zero would switch the consent reminder off instead of shrinking it.
const EXPIRY_BATCH_SIZE = Math.max(1, Math.floor(REST_QUERIES / 3 / EXPIRY_QUERIES_PER_USER))
const BANK_BATCH_SIZE = Math.floor((REST_QUERIES - EXPIRY_BATCH_SIZE * EXPIRY_QUERIES_PER_USER) / BANK_QUERIES_PER_USER)

/**
 * The daily run (the cron in wrangler.jsonc). It deletes the guests past their retention, then checks the
 * bills of each user who asked for a reminder and has an active hook or, when push is configured, a push
 * device, so a reminder does not wait for the user to open the app. It then reminds the users whose bank
 * consent ends inside its last week, and syncs the bank accounts of the users whose turn it is, so new
 * movements reach the review inbox without the user doing anything. A guest, a bill check, a reminder or
 * a bank account that fails is logged, and the rest still run. Without the instance secret bank sync is
 * off (S2), and without the push keys no reminder leaves the Worker; so a user who never configured a
 * bank sees no behavior change (S1).
 */
export async function runScheduled(
  db: Db,
  now = new Date(),
  options: { bankSecret?: string; push?: PushConfig | null } = {},
) {
  try {
    await deleteAbandonedGuests(db, now)
  } catch (error) {
    log.error('scheduled.guest_delete_failed', { job: 'guest_cleanup', error })
  }

  const day = Math.floor(now.getTime() / 86_400_000)
  const count = sql`count(*) over ()`
  const position = sql`row_number() over (order by ${userSettings.userId}) - 1`
  const webhookCohort = inArray(
    userSettings.userId,
    db.select({ userId: webhook.userId }).from(webhook).where(eq(webhook.active, true)),
  )
  const reachable = options.push
    ? or(
        webhookCohort,
        inArray(userSettings.userId, db.select({ userId: pushSubscription.userId }).from(pushSubscription)),
      )
    : webhookCohort
  const candidates = await db
    .select({
      userId: userSettings.userId,
      timezone: userSettings.timezone,
      reminderLeadDays: userSettings.reminderLeadDays,
      locale: userSettings.locale,
    })
    .from(userSettings)
    .innerJoin(user, eq(user.id, userSettings.userId))
    .where(
      and(
        gt(userSettings.reminderLeadDays, 0),
        or(eq(user.isAnonymous, false), isNull(user.isAnonymous)),
        reachable,
      ),
    )
    // Advance the window daily rather than permanently skipping users beyond the first batch.
    .orderBy(sql`((${position}) - ${day * REMINDER_BATCH_SIZE} % ${count} + ${count}) % ${count}`)
    .limit(REMINDER_BATCH_SIZE)
  for (const { userId, ...settings } of candidates) {
    try {
      await checkDueBills(db, userId, { ...settings, push: options.push })
    } catch (error) {
      log.error('scheduled.bill_check_failed', { job: 'due_bills', userId, error })
    }
  }

  if (options.push) {
    for (const { userId, locale } of await expiringConsentCohort(db, { day, size: EXPIRY_BATCH_SIZE, now })) {
      try {
        await remindExpiringConsents(db, userId, locale, options.push, now)
      } catch (error) {
        log.error('scheduled.bank_consent_reminder_failed', { job: 'expiry_reminder', userId, error })
      }
    }
  }

  if (bankSyncSecret(options.bankSecret)) {
    for (const { userId } of await bankSyncCohort(db, { day, size: BANK_BATCH_SIZE, now })) {
      try {
        await syncBankAccounts(db, userId, options.bankSecret, now)
      } catch (error) {
        log.error('scheduled.bank_sync_failed', { job: 'bank_sync', userId, error })
      }
    }
  }
}

/**
 * Deletes the abandoned guests and every row they own, in one batch: one statement per table whatever
 * the number of guests, so a backlog stays inside D1's per-invocation query limit. A guest is abandoned
 * when it is past its retention and no session of it is still alive; a guest still using the app keeps
 * its ledger. The cascade from the user row alone fails: a `restrict` foreign key rejects deleting a row
 * that a child still references, and the cascade does not order the children first. guestOwnedTables
 * lists parents before children, so the batch deletes them in reverse, then the user rows.
 */
async function deleteAbandonedGuests(db: Db, now: Date) {
  const abandoned = db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.isAnonymous, true),
        lt(user.createdAt, guestCutoff(now)),
        notExists(db.select({ id: session.id }).from(session).where(and(eq(session.userId, user.id), gt(session.expiresAt, now)))),
      ),
    )
  const statements: BatchItem<'sqlite'>[] = [...guestOwnedTables]
    .reverse()
    .map((table) => db.delete(table).where(inArray(table.userId, abandoned)))
  statements.push(db.delete(user).where(inArray(user.id, abandoned)))
  await db.batch(statements as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]])
}
