import { and, asc, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { user } from '../auth/auth.schema';
import { notBanned } from '../auth/not-banned';
import { categoryName } from '../categories/category-display';
import { category } from '../categories/category.schema';
import type { PushConfig } from '../push/push-config';
import { pushSubscription } from '../push/push-subscription.schema';
import { deliverPush, type PushOutcome } from '../push/send-push';
import { userSettings } from '../settings/settings.schema';
import { categorySpending } from './category-spending';
import { categoryExpenses, monthExpenseRows } from './get-category-spending';
import { latestSummaryMonth, monthChangePercent, summarizeMonth, summaryMonthDue } from './monthly-summary';

export type SummaryCandidate = {
  userId: string;
  timezone: string;
  locale: Locale;
  primaryCurrency: string;
  /** The month whose summary is due, YYYY-MM. */
  month: string;
};

/**
 * Whose monthly summary is due today: a signed-up user with a push device, whose day on their own
 * clock is inside the due week, and whose last summary is older than the month due. D1 knows no
 * timezone, so the query reads every user still owed a summary somewhere on Earth, and the clock
 * check runs here, before the cap: a user not on day 1 yet never takes a slot. No rotation is
 * needed: a claimed user leaves the list, so tomorrow's cap reaches the next ones.
 */
export async function monthlySummaryCohort(
  db: Db,
  { size, now }: { size: number; now: Date },
): Promise<SummaryCandidate[]> {
  const rows = await db
    .select({
      userId: userSettings.userId,
      timezone: userSettings.timezone,
      locale: userSettings.locale,
      primaryCurrency: userSettings.primaryCurrency,
      claimed: userSettings.monthlySummaryFor,
    })
    .from(userSettings)
    .innerJoin(user, eq(user.id, userSettings.userId))
    .where(
      and(
        or(eq(user.isAnonymous, false), isNull(user.isAnonymous)),
        notBanned(now),
        inArray(userSettings.userId, db.select({ userId: pushSubscription.userId }).from(pushSubscription)),
        or(isNull(userSettings.monthlySummaryFor), lt(userSettings.monthlySummaryFor, latestSummaryMonth(now))),
      ),
    )
    .orderBy(asc(userSettings.userId));

  return rows
    .flatMap(({ claimed, ...row }) => {
      const month = summaryMonthDue(row.timezone, now);
      return month && (claimed === null || claimed < month) ? [{ ...row, month }] : [];
    })
    .slice(0, size);
}

/**
 * Sends one user the summary of the month due, in one D1 batch plus the dead-device delete inside
 * `deliverPush`: the batch claims the month first, so a summary goes out once even when the push
 * fails, and reads the month's expenses, the devices and the category names. A month that spent
 * nothing is claimed and sends nothing. Returns what the push did, or null when it sent nothing.
 */
export async function sendMonthlySummary(
  db: Db,
  { userId, timezone, locale, primaryCurrency, month }: SummaryCandidate,
  push: PushConfig,
): Promise<PushOutcome | null> {
  const [, rows, subscriptions, categories] = await db.batch([
    db.update(userSettings).set({ monthlySummaryFor: month }).where(eq(userSettings.userId, userId)),
    monthExpenseRows(db, userId, timezone, month),
    db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId)),
    db
      .select({ id: category.id, name: category.name, systemKey: category.systemKey })
      .from(category)
      .where(eq(category.userId, userId)),
  ]);
  const summary = summarizeMonth(categorySpending(categoryExpenses(rows, timezone), month, primaryCurrency));
  if (!summary || subscriptions.length === 0) return null;
  const highlight = categories.find((row) => row.id === summary.highlight.categoryId);
  return deliverPush(db, userId, subscriptions, locale, push, {
    summary: {
      month,
      currency: summary.currency,
      totalCents: summary.totalCents,
      changePercent: monthChangePercent(summary),
      highlight: { kind: summary.highlight.kind, category: highlight ? categoryName(highlight, locale) : '' },
    },
  });
}
