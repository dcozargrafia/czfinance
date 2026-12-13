import { and, eq, isNull, lt, lte, or, sql } from 'drizzle-orm'
import type { Db } from '../../db'
import { todayIn } from '../../shared/dates'
import { fromCents } from '../../shared/money'
import { shiftDay } from '../calendar/calendar-days'
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema'
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema'
import { requireSettings, type Settings } from '../settings/get-settings'
import { isAnnounced } from './announcement-rule'
import { billDeliveryId, deliverWebhook, recurringTransferDeliveryId } from './deliver-webhook'
import { refuseGuest } from './webhooks'
import { webhook } from './webhook.schema'

export type DueCheck = {
  /** The bills that fell inside the lead time and had not been announced. */
  bills: number
  /** The recurring transfers that fell inside the same lead time and had not been announced. */
  transfers: number
  /** The calls that reached their endpoint. */
  delivered: number
  /** The calls that did not, and why. */
  failures: string[]
}

/** One due row of either table, as the single scan returns it. */
type DueRow = {
  kind: 'bill' | 'transfer'
  id: string
  name: string
  amountCents: number
  currency: string
  dueOn: string
}

/**
 * The due rows of both tables in one statement: a second select would spend the check's last query
 * on a user with nothing due, and the cron plans every statement it allows itself.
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
        ),
      ),
    )
  const transferScan = db
    .select({
      kind: sql<'bill' | 'transfer'>`'transfer'`.as('kind'),
      id: recurringTransfer.id,
      name: recurringTransfer.name,
      amountCents: recurringTransfer.amountCents,
      currency: recurringTransfer.currency,
      dueOn: recurringTransfer.nextDueOn,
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
        ),
      ),
    )
  return billScan.unionAll(transferScan)
}

/**
 * Single orchestration boundary for the due webhook announcements, called from cron
 * (`runScheduled`), `POST /api/webhooks/check`, and the web shell on load. It announces bills and
 * recurring transfers in one pass so a user reads one run, not two.
 *
 * Idempotency contract ("announce once per due date"):
 * - Announces rows due inside the user's lead time (and overdue ones) whose `notifiedOn` is still
 *   null or earlier than `nextDueOn`.
 * - Marks `notifiedOn = nextDueOn` only after every active hook received the delivery, so repeated
 *   calls from any entry point are safe no-ops for already-announced due dates.
 * - With no active hooks, or if any hook fails, `notifiedOn` is left unchanged so the next call
 *   retries; `billDeliveryId(bill.id, bill.nextDueOn)` and
 *   `recurringTransferDeliveryId(transfer.id, transfer.nextDueOn)` stay stable for receiver-side
 *   dedup.
 */
export async function checkDueBills(
  db: Db,
  userId: string,
  cronSettings?: Pick<Settings, 'timezone' | 'reminderLeadDays'>,
): Promise<DueCheck> {
  // Cron already joined the user and loaded settings; HTTP callers still check both here.
  if (!cronSettings) await refuseGuest(db, userId)
  const settings = cronSettings ?? (await requireSettings(db, userId))
  const leadDays = settings.reminderLeadDays
  if (leadDays === null || leadDays <= 0) return { bills: 0, transfers: 0, delivered: 0, failures: [] }

  const today = todayIn(settings.timezone)
  const until = shiftDay(today, leadDays)
  const due = await dueRows(db, userId, until)
  if (due.length === 0) return { bills: 0, transfers: 0, delivered: 0, failures: [] }

  const hooks = await db.select().from(webhook).where(and(eq(webhook.userId, userId), eq(webhook.active, true)))
  let delivered = 0
  const failures: string[] = []
  const announced: Record<DueRow['kind'], [id: string, dueOn: string][]> = { bill: [], transfer: [] }
  for (const row of due) {
    const isBill = row.kind === 'bill'
    const payload = {
      event: isBill ? 'bill.due' : 'recurring_transfer.due',
      occurredAt: new Date().toISOString(),
      [isBill ? 'bill' : 'recurringTransfer']: {
        id: row.id,
        name: row.name,
        amount: fromCents(row.amountCents),
        currency: row.currency,
        dueOn: row.dueOn,
      },
    }
    const deliveryId = isBill ? billDeliveryId(row.id, row.dueOn) : recurringTransferDeliveryId(row.id, row.dueOn)
    let received = 0
    for (const hook of hooks) {
      const result = await deliverWebhook(hook, payload.event, payload, deliveryId)
      if (result.delivered) {
        delivered++
        received++
      } else failures.push(`${hook.url}: ${result.error ?? 'the call failed'}`)
    }
    // Only a row every active hook received is announced: with no hook, or with any call failed,
    // the due date stays open and the next check calls every hook again.
    if (isAnnounced(received, hooks.length)) announced[row.kind].push([row.id, row.dueOn])
  }
  await markNotified(db, recurringExpense, userId, announced.bill)
  await markNotified(db, recurringTransfer, userId, announced.transfer)
  const bills = due.filter((row) => row.kind === 'bill').length
  return { bills, transfers: due.length - bills, delivered, failures }
}

/**
 * Stamps `notified_on` on the rows the delivery loop announced: one statement and one JSON bind per
 * table, whatever the number of due rows, and nothing at all when none was announced.
 */
async function markNotified(
  db: Db,
  table: typeof recurringExpense | typeof recurringTransfer,
  userId: string,
  announced: [id: string, dueOn: string][],
) {
  if (announced.length === 0) return
  await db.run(sql`
    update ${table}
    set ${sql.identifier(table.notifiedOn.name)} = delivered.value ->> 1
    from json_each(${JSON.stringify(announced)}) as delivered
    where ${table.id} = (delivered.value ->> 0) and ${table.userId} = ${userId}
  `)
}
