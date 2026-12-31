import { and, eq, getTableName, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import { countAttempt } from '../auth/count-attempt';
import { shiftDay } from '../calendar/calendar-days';
import type { PushConfig } from '../push/push-config';
import type { PushContent, PushKind } from '../push/push-copy';
import { pushSubscription } from '../push/push-subscription.schema';
import { deliverPushes, type PushOutcome } from '../push/send-push';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { requireSettings, type Settings } from '../settings/get-settings';
import { announceNotices, type Notice } from './announce-notices';
import { billDeliveryId, cardPaymentDeliveryId, recurringTransferDeliveryId } from './deliver-webhook';
import {
  cardPaymentPayload,
  cardPaymentScan,
  dueCardPayments,
  stampCardPayments,
  type CardPaymentStamp,
} from './due-card-payments';
import { refuseGuest } from './webhooks';
import { webhook } from './webhook.schema';

export type DueCheck = {
  /** The bills that fell inside the lead time and had not been announced. */
  bills: number;
  /** The recurring transfers that fell inside the same lead time and had not been announced. */
  transfers: number;
  /** The credit card payments inside the lead time whose date had not been announced. */
  cardPayments: number;
  /** The calls that reached their endpoint. */
  delivered: number;
  /** The calls that did not, and why. */
  failures: string[];
};

/**
 * What the cron reads back from one check: the public answer plus the push deliveries, which only
 * the cron makes. `POST /api/webhooks/check` answers with the `DueCheck` fields alone.
 */
export type CronDueCheck = DueCheck & { push: PushOutcome };

const nothingDue = (): CronDueCheck => ({
  bills: 0,
  transfers: 0,
  cardPayments: 0,
  delivered: 0,
  failures: [],
  push: { sent: 0, failed: 0, gone: 0 },
});

/** The settings the cron already read, plus the push config when notifications are on. */
export type CronDueSettings = Pick<Settings, 'timezone' | 'reminderLeadDays' | 'locale'> & {
  /** Present only on the cron path; `POST /api/webhooks/check` stays webhook-only. */
  push?: PushConfig | null;
};

/** One due row of either table, as the single scan returns it. */
type DueRow = {
  kind: 'bill' | 'transfer';
  id: string;
  name: string;
  amountCents: number;
  currency: string;
  dueOn: string;
  /** 1 while `notified_on` is null or earlier than the due date. */
  webhookOpen: number;
  /** 1 while `push_notified_on` is null or earlier than the due date. */
  pushOpen: number;
};

const DAY_MS = 86_400_000;

/** How many checks a user may ask for in an hour, counting only the ones with something to send. */
const CHECK_LIMIT = { max: 5, windowMs: 60 * 60 * 1000 };

/** What a hook receives for one due bill or recurring transfer. */
function dueNotice(row: DueRow, now: Date): Omit<Notice, 'announced'> {
  const isBill = row.kind === 'bill';
  const payload = {
    event: isBill ? 'bill.due' : 'recurring_transfer.due',
    occurredAt: now.toISOString(),
    [isBill ? 'bill' : 'recurringTransfer']: {
      id: row.id,
      name: row.name,
      amount: fromCents(row.amountCents),
      currency: row.currency,
      dueOn: row.dueOn,
    },
  };
  const deliveryId = isBill ? billDeliveryId(row.id, row.dueOn) : recurringTransferDeliveryId(row.id, row.dueOn);
  return { payload, deliveryId };
}

/** One row's pending stamps for the batch that writes them. */
type Stamp = { id: string; dueOn: string; webhook: boolean; push: boolean };

/**
 * The due rows of both tables in one statement: a second select would spend the check's last query
 * on a user with nothing due, and the cron plans every statement it allows itself. A row enters
 * when either channel still owes the due date, and carries which stamp is open.
 */
const dueRows = (db: Db, userId: string, until: string) => {
  const billScan = db
    .select({
      kind: sql<'bill' | 'transfer'>`'bill'`.as('kind'),
      id: recurringExpense.id,
      name: recurringExpense.name,
      amountCents: recurringExpense.amountCents,
      currency: recurringExpense.currency,
      dueOn: recurringExpense.nextDueOn,
      webhookOpen:
        sql<number>`case when ${recurringExpense.notifiedOn} is null or ${recurringExpense.notifiedOn} < ${recurringExpense.nextDueOn} then 1 else 0 end`.as(
          'webhookOpen',
        ),
      pushOpen:
        sql<number>`case when ${recurringExpense.pushNotifiedOn} is null or ${recurringExpense.pushNotifiedOn} < ${recurringExpense.nextDueOn} then 1 else 0 end`.as(
          'pushOpen',
        ),
    })
    .from(recurringExpense)
    .where(
      and(
        eq(recurringExpense.userId, userId),
        eq(recurringExpense.active, true),
        lte(recurringExpense.nextDueOn, until),
        or(
          isNull(recurringExpense.notifiedOn),
          lt(recurringExpense.notifiedOn, recurringExpense.nextDueOn),
          isNull(recurringExpense.pushNotifiedOn),
          lt(recurringExpense.pushNotifiedOn, recurringExpense.nextDueOn),
        ),
      ),
    );
  const transferScan = db
    .select({
      kind: sql<'bill' | 'transfer'>`'transfer'`.as('kind'),
      id: recurringTransfer.id,
      name: recurringTransfer.name,
      amountCents: recurringTransfer.amountCents,
      currency: recurringTransfer.currency,
      dueOn: recurringTransfer.nextDueOn,
      webhookOpen:
        sql<number>`case when ${recurringTransfer.notifiedOn} is null or ${recurringTransfer.notifiedOn} < ${recurringTransfer.nextDueOn} then 1 else 0 end`.as(
          'webhookOpen',
        ),
      pushOpen:
        sql<number>`case when ${recurringTransfer.pushNotifiedOn} is null or ${recurringTransfer.pushNotifiedOn} < ${recurringTransfer.nextDueOn} then 1 else 0 end`.as(
          'pushOpen',
        ),
    })
    .from(recurringTransfer)
    .where(
      and(
        eq(recurringTransfer.userId, userId),
        eq(recurringTransfer.active, true),
        lte(recurringTransfer.nextDueOn, until),
        or(
          isNull(recurringTransfer.notifiedOn),
          lt(recurringTransfer.notifiedOn, recurringTransfer.nextDueOn),
          isNull(recurringTransfer.pushNotifiedOn),
          lt(recurringTransfer.pushNotifiedOn, recurringTransfer.nextDueOn),
        ),
      ),
    );
  return billScan.unionAll(transferScan);
};

/**
 * Single orchestration boundary for the due announcements, called from cron (`runScheduled`) and
 * `POST /api/webhooks/check`. It announces bills, recurring transfers and credit card payments in one
 * pass so a user reads one run, not three.
 *
 * Idempotency contract ("announce once per due date per channel"):
 * - Webhooks: announces rows due inside the user's lead time (and overdue ones) whose `notifiedOn` is
 *   null or earlier than `nextDueOn`, and marks `notifiedOn = nextDueOn` only after every active
 *   hook received the delivery. One check makes a bounded number of calls (`announce-notices.ts`), and
 *   what it leaves out is still owed.
 * - Push (cron with a VAPID config only): sends at most one notification per kind (`bill_due`,
 *   `recurring_transfer_due`) per run, and marks `pushNotifiedOn = nextDueOn` when the user had at
 *   least one subscription, whatever the send outcome. With no device, or when the time limit left the
 *   push behind (`deliverPushes`), nothing is stamped, so it is still owed. The HTTP check never reads subscriptions or writes the push stamp.
 * - Card payments (#177): one webhook call and one push per card and payment date, because each push
 *   says its date and amount. The stamps live in `card_payment_notice`, not on the statement: a
 *   payment is announced while its statement is missing too. A paid statement announces nothing.
 * - With no active hooks, or if any hook fails, `notifiedOn` is left unchanged so the next call
 *   retries; `billDeliveryId(bill.id, bill.nextDueOn)` and
 *   `recurringTransferDeliveryId(transfer.id, transfer.nextDueOn)` stay stable for receiver-side
 *   dedup.
 */
export async function checkDueBills(db: Db, userId: string, cronSettings?: CronDueSettings): Promise<CronDueCheck> {
  // Cron already joined the user and loaded settings; HTTP callers still check both here.
  if (!cronSettings) await refuseGuest(db, userId);
  const settings = cronSettings ?? (await requireSettings(db, userId));
  const leadDays = settings.reminderLeadDays;
  if (leadDays === null || leadDays <= 0) return nothingDue();

  const pushConfig = cronSettings?.push ?? null;
  const now = new Date();
  const today = todayIn(settings.timezone, now);
  const until = shiftDay(today, leadDays);
  // The scan finds a row when either channel is open; this invocation only handles the channels it
  // has: webhooks always, and push only on the cron path with a VAPID config.
  // The bills and the cards are read in one db.batch(), which D1 counts as one query.
  const [scanned, cards] = await db.batch([dueRows(db, userId, until), cardPaymentScan(db, userId, today)]);
  const due = scanned.filter((row) => row.webhookOpen === 1 || (pushConfig !== null && row.pushOpen === 1));
  const cardPayments = dueCardPayments(cards, { today, until, timeZone: settings.timezone, now }).filter(
    (payment) => payment.webhookOpen || (pushConfig !== null && payment.pushOpen),
  );
  if (due.length === 0 && cardPayments.length === 0) return nothingDue();

  const hooksQuery = db
    .select()
    .from(webhook)
    .where(and(eq(webhook.userId, userId), eq(webhook.active, true)));
  let hooks: (typeof webhook.$inferSelect)[];
  let subscriptions: (typeof pushSubscription.$inferSelect)[] = [];
  if (pushConfig) {
    // A db.batch() is one D1 query whatever statements it carries: the cron reads the hooks and the
    // push devices together, while the HTTP path reads only the hooks.
    const [hookRows, subscriptionRows] = await db.batch([
      hooksQuery,
      db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId)),
    ]);
    hooks = hookRows;
    subscriptions = subscriptionRows;
  } else {
    const [hookRows] = await db.batch([hooksQuery]);
    hooks = hookRows;
  }

  const stamps: Record<DueRow['kind'], Map<string, Stamp>> = { bill: new Map(), transfer: new Map() };
  const stampOf = (row: DueRow) => {
    const table = stamps[row.kind];
    const existing = table.get(row.id);
    if (existing) return existing;
    const created: Stamp = { id: row.id, dueOn: row.dueOn, webhook: false, push: false };
    table.set(row.id, created);
    return created;
  };

  const cardStamps = cardPayments.map(({ cardId, dueOn }): CardPaymentStamp => ({
    cardId,
    dueOn,
    webhook: false,
    push: false,
  }));
  const notices: Notice[] = [
    ...due.flatMap((row) =>
      row.webhookOpen ? [{ ...dueNotice(row, now), announced: () => (stampOf(row).webhook = true) }] : [],
    ),
    ...cardPayments.flatMap((payment, index) =>
      payment.webhookOpen
        ? [
            {
              payload: {
                event: 'card_payment.due',
                occurredAt: now.toISOString(),
                cardPayment: cardPaymentPayload(payment),
              },
              deliveryId: cardPaymentDeliveryId(payment.cardId, payment.dueOn),
              announced: () => (cardStamps[index]!.webhook = true),
            },
          ]
        : [],
    ),
  ];
  // The web asks for a check each time it opens, so one that calls nobody is not counted.
  if (!cronSettings && hooks.length > 0 && notices.length > 0) {
    if (!(await countAttempt(db, `webhook-check:${userId}`, CHECK_LIMIT))) throw new AppError('rate_limited', 429);
  }
  const { delivered, failures } = await announceNotices(hooks, notices, Math.floor(now.getTime() / DAY_MS));

  const pushKinds: PushKind[] = [];
  let push = nothingDue().push;
  if (pushConfig && cronSettings && subscriptions.length > 0) {
    const anyPushOpen = (kind: DueRow['kind']) => due.some((row) => row.kind === kind && row.pushOpen === 1);
    if (anyPushOpen('bill')) pushKinds.push('bill_due');
    if (anyPushOpen('transfer')) pushKinds.push('recurring_transfer_due');
    const cardPushes: PushContent[] = cardPayments.flatMap(({ pushOpen, remainingCents, ...payment }) =>
      pushOpen ? [{ cardPayment: { ...payment, amountCents: remainingCents } }] : [],
    );
    const pushes = [...pushKinds, ...cardPushes];
    if (pushes.length > 0) {
      // One push per kind covers every due row of that kind, and each card payment has its own;
      // deliverPushes removes every gone device in one statement. The stamp is written whatever the
      // send outcome, once the push went out: one the time limit left behind is still owed.
      const delivery = await deliverPushes(db, userId, subscriptions, cronSettings.locale, pushConfig, pushes);
      push = delivery.outcome;
      const sentKinds = pushKinds.slice(0, delivery.attempted);
      for (const row of due) {
        if (row.pushOpen !== 1) continue;
        if (sentKinds.includes(row.kind === 'bill' ? 'bill_due' : 'recurring_transfer_due')) stampOf(row).push = true;
      }
      let cardPushesSent = delivery.attempted - sentKinds.length;
      cardPayments.forEach((payment, index) => {
        if (payment.pushOpen && cardPushesSent-- > 0) cardStamps[index]!.push = true;
      });
    }
  }

  await writeStamps(db, userId, stamps, cardStamps);

  const bills = due.filter((row) => row.kind === 'bill').length;
  return { bills, transfers: due.length - bills, cardPayments: cardPayments.length, delivered, failures, push };
}

/**
 * Writes both channels' stamps in one db.batch() (one D1 query): the card payment notices, and one
 * update per due table with a JSON flag per row for the two columns. Nothing to stamp writes nothing.
 * A row edited to an earlier date while the calls ran is left unstamped: that date is still owed.
 */
async function writeStamps(
  db: Db,
  userId: string,
  stamps: Record<DueRow['kind'], Map<string, Stamp>>,
  cardStamps: CardPaymentStamp[],
) {
  const statements: ReturnType<D1Database['prepare']>[] = [];
  for (const kind of ['bill', 'transfer'] as const) {
    const rows = [...stamps[kind].values()].filter((stamp) => stamp.webhook || stamp.push);
    if (rows.length === 0) continue;
    const table = kind === 'bill' ? recurringExpense : recurringTransfer;
    const tableName = getTableName(table);
    const values = rows.map(({ id, dueOn, webhook, push }) => [id, dueOn, webhook ? 1 : 0, push ? 1 : 0]);
    statements.push(
      db.$client
        .prepare(
          `update "${tableName}"
           set "${table.notifiedOn.name}" = case
                 when cast(delivered.value ->> 2 as integer) = 1 then delivered.value ->> 1
                 else "${tableName}"."${table.notifiedOn.name}"
               end,
               "${table.pushNotifiedOn.name}" = case
                 when cast(delivered.value ->> 3 as integer) = 1 then delivered.value ->> 1
                 else "${tableName}"."${table.pushNotifiedOn.name}"
               end
           from json_each(?) as delivered
           where "${tableName}"."${table.id.name}" = (delivered.value ->> 0)
             and "${tableName}"."${table.userId.name}" = ?
             and "${tableName}"."${table.nextDueOn.name}" >= (delivered.value ->> 1)`,
        )
        .bind(JSON.stringify(values), userId),
    );
  }
  const announced = cardStamps.filter((stamp) => stamp.webhook || stamp.push);
  if (announced.length > 0) statements.push(stampCardPayments(db, userId, announced));
  if (statements.length === 0) return;
  await db.$client.batch(statements);
}
