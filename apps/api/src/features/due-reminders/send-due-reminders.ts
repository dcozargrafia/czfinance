import { and, eq, getTableName, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { shiftDay } from '../calendar/calendar-days';
import type { PushConfig } from '../push/push-config';
import type { PushContent } from '../push/push-copy';
import { pushSubscription } from '../push/push-subscription.schema';
import { deliverPushes, type PushOutcome } from '../push/send-push';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import type { Settings } from '../settings/get-settings';
import { cardPaymentScan, dueCardPayments, stampCardPayments } from './due-card-payments';

/** What one user's reminders did: the daily run's summary reads it. */
export type DueReminders = {
  /** The bills that fell inside the lead time and had not been announced. */
  bills: number;
  /** The recurring transfers that fell inside the same lead time and had not been announced. */
  transfers: number;
  /** The credit card payments inside the lead time whose date had not been announced. */
  cardPayments: number;
  push: PushOutcome;
};

/** The settings the cron already read, plus the push config. */
export type ReminderSettings = Pick<Settings, 'timezone' | 'reminderLeadDays' | 'locale'> & { push: PushConfig };

const nothingDue = (): DueReminders => ({
  bills: 0,
  transfers: 0,
  cardPayments: 0,
  push: { sent: 0, failed: 0, gone: 0 },
});

/** One due row of either table, as the single scan returns it. */
type DueRow = { kind: 'bill' | 'transfer'; id: string; dueOn: string };

const PUSH_KINDS = { bill: 'bill_due', transfer: 'recurring_transfer_due' } as const;

/**
 * The due rows of both tables in one statement: a second select would spend one more of the queries
 * the cron plans. A row enters while its stamp is null or earlier than its due date.
 */
const dueRows = (db: Db, userId: string, until: string) => {
  const billScan = db
    .select({
      kind: sql<DueRow['kind']>`'bill'`.as('kind'),
      id: recurringExpense.id,
      dueOn: recurringExpense.nextDueOn,
    })
    .from(recurringExpense)
    .where(
      and(
        eq(recurringExpense.userId, userId),
        eq(recurringExpense.active, true),
        lte(recurringExpense.nextDueOn, until),
        or(isNull(recurringExpense.pushNotifiedOn), lt(recurringExpense.pushNotifiedOn, recurringExpense.nextDueOn)),
      ),
    );
  const transferScan = db
    .select({
      kind: sql<DueRow['kind']>`'transfer'`.as('kind'),
      id: recurringTransfer.id,
      dueOn: recurringTransfer.nextDueOn,
    })
    .from(recurringTransfer)
    .where(
      and(
        eq(recurringTransfer.userId, userId),
        eq(recurringTransfer.active, true),
        lte(recurringTransfer.nextDueOn, until),
        or(isNull(recurringTransfer.pushNotifiedOn), lt(recurringTransfer.pushNotifiedOn, recurringTransfer.nextDueOn)),
      ),
    );
  return billScan.unionAll(transferScan);
};

/**
 * Pushes one user's due reminders, called from the cron (`runScheduled`). Bills, recurring transfers
 * and credit card payments go in one pass, so a user costs one check, not three.
 *
 * Each due date is announced once:
 * - Bills and recurring transfers: one notification per kind (`bill_due`, `recurring_transfer_due`)
 *   covers every row due inside the user's lead time, overdue ones included, and each row is stamped
 *   with `pushNotifiedOn = nextDueOn`.
 * - Card payments (#177): one push per card and payment date, because each says its date and amount.
 *   The stamp is a row in `card_payment_notice`, not on the statement: a payment is announced while
 *   its statement is missing too. A paid statement announces nothing.
 * - The stamp is written once the push went out, whatever its outcome. With no device, or when the
 *   time limit left the push behind (`deliverPushes`), nothing is stamped, so it is still owed.
 */
export async function sendDueReminders(db: Db, userId: string, settings: ReminderSettings): Promise<DueReminders> {
  const leadDays = settings.reminderLeadDays;
  if (leadDays === null || leadDays <= 0) return nothingDue();

  const now = new Date();
  const today = todayIn(settings.timezone, now);
  const until = shiftDay(today, leadDays);
  // The bills and the cards are read in one db.batch(), which D1 counts as one query.
  const [due, cards] = await db.batch([dueRows(db, userId, until), cardPaymentScan(db, userId, today)]);
  const cardPayments = dueCardPayments(cards, { today, until, timeZone: settings.timezone, now });
  if (due.length === 0 && cardPayments.length === 0) return nothingDue();

  const subscriptions = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId));
  const kinds = (['bill', 'transfer'] as const).filter((kind) => due.some((row) => row.kind === kind));
  const pushes: PushContent[] = [
    ...kinds.map((kind) => PUSH_KINDS[kind]),
    ...cardPayments.map(({ cardId, name, currency, dueOn, remainingCents }) => ({
      cardPayment: { cardId, name, currency, dueOn, amountCents: remainingCents },
    })),
  ];
  // The pushes go out in this order, so the first `attempted` of them are the ones to stamp.
  const { outcome, attempted } = await deliverPushes(db, userId, subscriptions, settings.locale, settings.push, pushes);
  const sentKinds = kinds.slice(0, attempted);
  const announced = due.filter((row) => sentKinds.includes(row.kind));
  await writeStamps(db, userId, announced, cardPayments.slice(0, attempted - sentKinds.length));

  const bills = due.filter((row) => row.kind === 'bill').length;
  return { bills, transfers: due.length - bills, cardPayments: cardPayments.length, push: outcome };
}

/**
 * Writes every stamp in one db.batch() (one D1 query): one update per due table, and the card payment
 * notices. Nothing to stamp writes nothing. A row edited to an earlier date while the calls ran is
 * left unstamped: that date is still owed.
 */
async function writeStamps(
  db: Db,
  userId: string,
  announced: DueRow[],
  cardPayments: { cardId: string; dueOn: string }[],
) {
  const statements: ReturnType<D1Database['prepare']>[] = [];
  for (const kind of ['bill', 'transfer'] as const) {
    const values = announced.filter((row) => row.kind === kind).map(({ id, dueOn }) => [id, dueOn]);
    if (values.length === 0) continue;
    const table = kind === 'bill' ? recurringExpense : recurringTransfer;
    const tableName = getTableName(table);
    statements.push(
      db.$client
        .prepare(
          `update "${tableName}"
           set "${table.pushNotifiedOn.name}" = sent.value ->> 1
           from json_each(?) as sent
           where "${tableName}"."${table.id.name}" = (sent.value ->> 0)
             and "${tableName}"."${table.userId.name}" = ?
             and "${tableName}"."${table.nextDueOn.name}" >= (sent.value ->> 1)`,
        )
        .bind(JSON.stringify(values), userId),
    );
  }
  if (cardPayments.length > 0) statements.push(stampCardPayments(db, userId, cardPayments));
  if (statements.length > 0) await db.$client.batch(statements);
}
