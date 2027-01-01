import { and, eq, gt, inArray, isNull, lt, notExists, or, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { log } from '../../shared/log';
import { session, user } from '../auth/auth.schema';
import { notBanned } from '../auth/not-banned';
import { expiringConsentCohort, remindExpiringConsents } from '../bank-sync/remind-expiring-consents';
import { bankSyncSecret } from '../bank-sync/save-credentials';
import { bankSyncCohort, syncBankAccounts } from '../bank-sync/sync-bank-accounts';
import { inSummaryWindow } from '../spending/monthly-summary';
import { monthlySummaryCohort, sendMonthlySummary } from '../spending/send-monthly-summary';
import { deleteStoredFiles } from '../documents/delete-stored-files';
import type { DocumentBucket } from '../documents/document-bucket';
import { document } from '../documents/document.schema';
import type { PushConfig } from '../push/push-config';
import type { PushOutcome } from '../push/send-push';
import { pushSubscription } from '../push/push-subscription.schema';
import { userSettings } from '../settings/settings.schema';
import { deleteOwnedRows } from '../user-data/delete-owned-rows';
import { checkDueBills } from '../webhooks/check-due-bills';
import { webhook } from '../webhooks/webhook.schema';
import { guestCutoff } from './guest-retention';

/**
 * D1 allows 50 queries per invocation, and this run plans them in full: guest cleanup is one
 * `db.batch()` call, which D1 counts as one query against the per-invocation limit however many
 * statements it carries (https://developers.cloudflare.com/d1/platform/limits/#batch-limits), each
 * of the three daily jobs reads its cohort with one query, a due check costs up to four: one
 * `db.batch()` that scans both due tables and the credit cards, one `db.batch()` that reads the hooks and the push subscriptions, the dead-device
 * delete inside `deliverPush` (one statement however many endpoints answered gone), and one
 * `db.batch()` that writes both tables' `notified_on` and `push_notified_on` stamps and the card
 * payment notices. A bank sync
 * costs three (one account read that carries the credential, one insert for every movement it
 * found, one update for every window it moves), and an expiry reminder three (the subscription
 * read, the `reminded_for` write, and one delete that removes every endpoint that answered gone,
 * however many). What is left is shared: the bill reminders keep two thirds, because they serve
 * every user who asked for one, and the rest goes to the daily sync and the expiry reminder, which
 * keeps at least one slot: a reminder only reaches a consent inside its last week, and a floor of
 * zero would switch the reminder off instead of shrinking it.
 *
 * The monthly summary (#60) borrows its share only on the days it can be due, with push on: its
 * cohort read, then two queries a user (one `db.batch()` that claims the month and reads the
 * expenses, the devices and the category names, and the dead-device delete). Those days the bill
 * reminders and the expiry reminder give up one slot each; the bank sync keeps its four.
 */
const QUERY_BUDGET = 50;
const GUEST_CLEANUP_QUERIES = 1;
const COHORT_READ_QUERIES = 3;
// Four in the worst case: the due scan batch, one batch reading hooks and push subscriptions, the
// dead-device delete in deliverPush, and one batch with every stamp.
const BILL_QUERIES_PER_USER = 4;
const BANK_QUERIES_PER_USER = 3;
const EXPIRY_QUERIES_PER_USER = 3;
const SUMMARY_BATCH_SIZE = 3;
const SUMMARY_QUERIES = 1 + SUMMARY_BATCH_SIZE * 2;

/**
 * Each daily cohort's size. The cohorts are independent of guestOwnedTables: the cleanup batch always
 * costs one query. Today 7 bill reminders, 2 consent reminders and 4 bank syncs; 6, 1 and 4 on a
 * summary day.
 */
export function cohortSizes(summaryDay: boolean) {
  const shared = QUERY_BUDGET - GUEST_CLEANUP_QUERIES - COHORT_READ_QUERIES - (summaryDay ? SUMMARY_QUERIES : 0);
  const reminders = Math.floor((shared * 2) / 3 / BILL_QUERIES_PER_USER);
  const rest = shared - reminders * BILL_QUERIES_PER_USER;
  // At least one slot: a floor of zero would switch the consent reminder off instead of shrinking it.
  const expiry = Math.max(1, Math.floor(rest / 3 / EXPIRY_QUERIES_PER_USER));
  const bank = Math.floor((rest - expiry * EXPIRY_QUERIES_PER_USER) / BANK_QUERIES_PER_USER);
  return { reminders, expiry, bank };
}

/**
 * The daily run (the cron in wrangler.jsonc). It deletes the guests past their retention, then checks the
 * bills of each user who asked for a reminder and has an active hook or, when push is configured, a push
 * device, so a reminder does not wait for the user to open the app. It then reminds the users whose bank
 * consent ends inside its last week, and syncs the bank accounts of the users whose turn it is, so new
 * movements reach the review inbox without the user doing anything. In the first week of a month it
 * last sends each user with a push device the summary of the month before (#60). A guest, a bill check, a reminder or
 * a bank account that fails is logged, and the rest still run. A banned user is in none of the cohorts, and
 * what it is owed stays unmarked, so it goes out once the ban ends. Without the instance secret bank sync is
 * off (S2), and without the push keys no reminder leaves the Worker; so a user who never configured a
 * bank sees no behavior change (S1).
 */
async function runJobs(
  db: Db,
  now: Date,
  options: { bankSecret?: string; push?: PushConfig | null; documents?: DocumentBucket<string | string[]> },
) {
  try {
    await job('guest_cleanup', { guests: 0, rows: 0, files: 0, filesLeft: 0 }, async (summary) => {
      const { fileKeys, ...deleted } = await deleteAbandonedGuests(db, now);
      Object.assign(summary, deleted, { files: fileKeys.length });
      if (fileKeys.length === 0) return;
      summary.filesLeft = options.documents ? await deleteStoredFiles(options.documents, fileKeys) : fileKeys.length;
      if (summary.filesLeft > 0)
        log.error('scheduled.guest_files_left', { job: 'guest_cleanup', count: summary.filesLeft });
    });
  } catch (error) {
    log.error('scheduled.guest_delete_failed', { job: 'guest_cleanup', error });
  }

  const day = Math.floor(now.getTime() / 86_400_000);
  const summaryDay = Boolean(options.push) && inSummaryWindow(now);
  const sizes = cohortSizes(summaryDay);

  await job('due_bills', { cap: sizes.reminders, users: 0, failedUsers: 0, ...dueCounts() }, async (summary) => {
    const candidates = await reminderCohort(db, { day, size: sizes.reminders, now }, options.push);
    summary.users = candidates.length;
    for (const { userId, ...settings } of candidates) {
      try {
        const check = await checkDueBills(db, userId, { ...settings, push: options.push });
        summary.bills += check.bills;
        summary.transfers += check.transfers;
        summary.cardPayments += check.cardPayments;
        summary.webhookCalls += check.delivered + check.failures.length;
        summary.webhookFailures += check.failures.length;
        addPush(summary, check.push);
      } catch (error) {
        summary.failedUsers += 1;
        log.error('scheduled.bill_check_failed', { job: 'due_bills', userId, error });
      }
    }
  });

  const pushOn = Boolean(options.push);
  const expiry = { enabled: pushOn, cap: sizes.expiry, users: 0, failedUsers: 0, reminded: 0, ...pushCounts() };
  await job('expiry_reminder', expiry, async (summary) => {
    if (!options.push) return;
    const cohort = await expiringConsentCohort(db, { day, size: sizes.expiry, now });
    summary.users = cohort.length;
    for (const { userId, locale } of cohort) {
      try {
        const push = await remindExpiringConsents(db, userId, locale, options.push, now);
        if (!push) continue;
        summary.reminded += 1;
        addPush(summary, push);
      } catch (error) {
        summary.failedUsers += 1;
        log.error('scheduled.bank_consent_reminder_failed', { job: 'expiry_reminder', userId, error });
      }
    }
  });

  const bankOn = Boolean(bankSyncSecret(options.bankSecret));
  const bank = {
    enabled: bankOn,
    cap: sizes.bank,
    users: 0,
    failedUsers: 0,
    accounts: 0,
    accountFailures: 0,
    pages: 0,
    movements: 0,
    stored: 0,
  };
  await job('bank_sync', bank, async (summary) => {
    if (!bankOn) return;
    const cohort = await bankSyncCohort(db, { day, size: sizes.bank, now });
    summary.users = cohort.length;
    for (const { userId } of cohort) {
      try {
        const sync = await syncBankAccounts(db, userId, options.bankSecret, now);
        summary.accounts += sync.links + sync.failures;
        summary.accountFailures += sync.failures;
        summary.pages += sync.pages;
        summary.movements += sync.movements;
        summary.stored += sync.stored;
      } catch (error) {
        summary.failedUsers += 1;
        log.error('scheduled.bank_sync_failed', { job: 'bank_sync', userId, error });
      }
    }
  });

  const monthly = {
    enabled: summaryDay,
    cap: SUMMARY_BATCH_SIZE,
    users: 0,
    failedUsers: 0,
    summarized: 0,
    empty: 0,
    ...pushCounts(),
  };
  await job('monthly_summary', monthly, async (summary) => {
    if (!summaryDay || !options.push) return;
    const cohort = await monthlySummaryCohort(db, { size: SUMMARY_BATCH_SIZE, now });
    summary.users = cohort.length;
    for (const candidate of cohort) {
      try {
        const push = await sendMonthlySummary(db, candidate, options.push);
        if (!push) {
          summary.empty += 1;
          continue;
        }
        summary.summarized += 1;
        addPush(summary, push);
      } catch (error) {
        summary.failedUsers += 1;
        log.error('scheduled.monthly_summary_failed', { job: 'monthly_summary', userId: candidate.userId, error });
      }
    }
  });
}

/**
 * The daily run, logged when a job stops it. What it throws is generic, because the platform writes an
 * uncaught error as it is, and it still throws so that the run counts as failed.
 */
export async function runScheduled(db: Db, now = new Date(), options: Parameters<typeof runJobs>[2] = {}) {
  try {
    await runJobs(db, now, options);
  } catch (error) {
    log.error('scheduled.run_failed', { error });
    throw new Error('the scheduled run failed');
  }
}

/** A job's summary holds counts and flags only: no id, name, amount or endpoint ever enters it. */
type JobSummary = Record<string, number | boolean>;

/**
 * Runs one job and logs its summary on the way out, whatever happened (#108): a run cut short still
 * leaves the lines of the jobs before it, and `failed` tells a job that threw from one with nothing
 * to do. Every count comes from what the job already returned, never from a query of its own.
 */
async function job<T extends JobSummary>(name: string, summary: T, work: (summary: T) => Promise<void>) {
  const startedAt = Date.now();
  let failed = true;
  try {
    await work(summary);
    failed = false;
  } finally {
    // Workers only advance the clock on I/O, so this is the job's wall time, not its CPU time.
    log.info('scheduled.job_summary', { job: name, ...summary, failed, elapsedMs: Date.now() - startedAt });
  }
}

const pushCounts = () => ({ pushes: 0, pushFailures: 0, devicesGone: 0 });

const dueCounts = () => ({
  bills: 0,
  transfers: 0,
  cardPayments: 0,
  webhookCalls: 0,
  webhookFailures: 0,
  ...pushCounts(),
});

function addPush(summary: ReturnType<typeof pushCounts>, push: PushOutcome) {
  summary.pushes += push.sent + push.failed + push.gone;
  summary.pushFailures += push.failed;
  summary.devicesGone += push.gone;
}

/**
 * Today's bill reminders: the users who asked for one and can be reached by an active hook or, when
 * push is configured, a push device, rotated daily so a cohort smaller than the list reaches everyone.
 */
function reminderCohort(
  db: Db,
  { day, size, now }: { day: number; size: number; now: Date },
  push: PushConfig | null | undefined,
) {
  const count = sql`count(*) over ()`;
  const position = sql`row_number() over (order by ${userSettings.userId}) - 1`;
  const webhookCohort = inArray(
    userSettings.userId,
    db.select({ userId: webhook.userId }).from(webhook).where(eq(webhook.active, true)),
  );
  const reachable = push
    ? or(
        webhookCohort,
        inArray(userSettings.userId, db.select({ userId: pushSubscription.userId }).from(pushSubscription)),
      )
    : webhookCohort;
  return (
    db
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
          notBanned(now),
          reachable,
        ),
      )
      // Advance the window daily rather than permanently skipping users beyond the first batch.
      .orderBy(sql`((${position}) - ${day * size} % ${count} + ${count}) % ${count}`)
      .limit(size)
  );
}

/**
 * Deletes the abandoned guests and every row they own, in one batch: one statement per table whatever
 * the number of guests, so a backlog stays inside D1's per-invocation query limit. A guest is abandoned
 * when it is past its retention and no session of it was renewed within it; a guest still using the app keeps
 * its ledger. The cascade from the user row alone fails: a `restrict` foreign key rejects deleting a row
 * that a child still references, and the cascade does not order the children first. `deleteOwnedRows`
 * removes the guest-owned tables in reverse, then the auth rows, then the user rows. The batch first reads
 * the keys of the files those guests stored: it is the same transaction, so they are the files of the rows
 * it deletes, and a file goes only once its row is gone. It returns the keys, and how many guests and rows
 * went, read from the batch's own answer.
 */
async function deleteAbandonedGuests(db: Db, now: Date) {
  const cutoff = guestCutoff(now);
  const abandoned = db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.isAnonymous, true),
        lt(user.createdAt, cutoff),
        notExists(
          db
            .select({ id: session.id })
            .from(session)
            .where(and(eq(session.userId, user.id), gt(session.updatedAt, cutoff))),
        ),
      ),
    );
  const [files, ...results] = await db.batch([
    db.select({ key: document.r2Key }).from(document).where(inArray(document.userId, abandoned)),
    ...deleteOwnedRows(db, abandoned),
  ]);
  // The last statement deletes the user rows: its changes are the guests, the sum is every row.
  const changes = results.map((result) => (result as { meta: { changes: number } }).meta.changes);
  return {
    guests: changes.at(-1) ?? 0,
    rows: changes.reduce((total, rows) => total + rows, 0),
    fileKeys: files.map(({ key }) => key),
  };
}
