import { and, eq, gt, inArray, isNull, lt, notExists, or, sql } from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { Db } from '../../db'
import { log } from '../../shared/log'
import { session, user } from '../auth/auth.schema'
import { guestOwnedTables } from '../demo/move-guest-data'
import { userSettings } from '../settings/settings.schema'
import { checkDueBills } from '../webhooks/check-due-bills'
import { webhook } from '../webhooks/webhook.schema'
import { guestCutoff } from './guest-retention'

// Stay under D1's 50-query budget: guest cleanup, one candidate read, and up to three queries per check.
const REMINDER_BATCH_SIZE = Math.floor((50 - guestOwnedTables.length - 2) / 3)

/**
 * The daily run (the cron in wrangler.jsonc). It deletes the guests past their retention, then checks the
 * bills of each user who asked for a reminder and has an active hook, so a reminder does not wait for the
 * user to open the app. A guest or a bill check that fails is logged, and the rest still run.
 */
export async function runScheduled(db: Db, now = new Date()) {
  try {
    await deleteAbandonedGuests(db, now)
  } catch (error) {
    log.error('scheduled.guest_delete_failed', { job: 'guest_cleanup', error })
  }

  const day = Math.floor(now.getTime() / 86_400_000)
  const count = sql`count(*) over ()`
  const position = sql`row_number() over (order by ${userSettings.userId}) - 1`
  const candidates = await db
    .select({ userId: userSettings.userId, timezone: userSettings.timezone, reminderLeadDays: userSettings.reminderLeadDays })
    .from(userSettings)
    .innerJoin(user, eq(user.id, userSettings.userId))
    .where(
      and(
        gt(userSettings.reminderLeadDays, 0),
        or(eq(user.isAnonymous, false), isNull(user.isAnonymous)),
        inArray(userSettings.userId, db.select({ userId: webhook.userId }).from(webhook).where(eq(webhook.active, true))),
      ),
    )
    // Advance the window daily rather than permanently skipping users beyond the first batch.
    .orderBy(sql`((${position}) - ${day * REMINDER_BATCH_SIZE} % ${count} + ${count}) % ${count}`)
    .limit(REMINDER_BATCH_SIZE)
  for (const { userId, ...settings } of candidates) {
    try {
      await checkDueBills(db, userId, settings)
    } catch (error) {
      log.error('scheduled.bill_check_failed', { job: 'due_bills', userId, error })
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
