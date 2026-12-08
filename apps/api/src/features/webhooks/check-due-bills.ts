import { and, eq, isNull, lt, lte, or, sql } from 'drizzle-orm'
import type { Db } from '../../db'
import { todayIn } from '../../shared/dates'
import { fromCents } from '../../shared/money'
import { shiftDay } from '../calendar/calendar-days'
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema'
import { requireSettings, type Settings } from '../settings/get-settings'
import { isAnnounced } from './announcement-rule'
import { billDeliveryId, deliverWebhook } from './deliver-webhook'
import { refuseGuest } from './webhooks'
import { webhook } from './webhook.schema'

export type DueCheck = {
  /** The bills that fell inside the lead time and had not been announced. */
  bills: number
  /** The calls that reached their endpoint. */
  delivered: number
  /** The calls that did not, and why. */
  failures: string[]
}

/**
 * Single orchestration boundary for due-bill webhook announcements, called from cron
 * (`runScheduled`), `POST /api/webhooks/check`, and the web shell on load.
 *
 * Idempotency contract ("announce once per due date"):
 * - Announces bills due inside the user's lead time (and overdue ones) whose `notifiedOn` is still
 *   null or earlier than `nextDueOn`.
 * - Marks `notifiedOn = nextDueOn` only after every active hook received the delivery, so repeated
 *   calls from any entry point are safe no-ops for already-announced due dates.
 * - With no active hooks, or if any hook fails, `notifiedOn` is left unchanged so the next call
 *   retries; `billDeliveryId(bill.id, bill.nextDueOn)` stays stable for receiver-side dedup.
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
  if (leadDays === null || leadDays <= 0) return { bills: 0, delivered: 0, failures: [] }

  const today = todayIn(settings.timezone)
  const until = shiftDay(today, leadDays)
  const bills = await db
    .select()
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
  if (bills.length === 0) return { bills: 0, delivered: 0, failures: [] }

  const hooks = await db.select().from(webhook).where(and(eq(webhook.userId, userId), eq(webhook.active, true)))
  let delivered = 0
  const failures: string[] = []
  const announced: [id: string, dueOn: string][] = []
  for (const bill of bills) {
    const payload = {
      event: 'bill.due',
      occurredAt: new Date().toISOString(),
      bill: {
        id: bill.id,
        name: bill.name,
        amount: fromCents(bill.amountCents),
        currency: bill.currency,
        dueOn: bill.nextDueOn,
      },
    }
    let received = 0
    for (const hook of hooks) {
      const result = await deliverWebhook(hook, 'bill.due', payload, billDeliveryId(bill.id, bill.nextDueOn))
      if (result.delivered) {
        delivered++
        received++
      } else failures.push(`${hook.url}: ${result.error ?? 'the call failed'}`)
    }
    // Only a bill every active hook received is announced: with no hook, or with any call failed,
    // the due date stays open and the next check calls every hook again.
    if (isAnnounced(received, hooks.length)) announced.push([bill.id, bill.nextDueOn])
  }
  if (announced.length > 0) {
    // One statement and one JSON bind, regardless of how many bills were delivered.
    await db.run(sql`
      update ${recurringExpense}
      set ${sql.identifier(recurringExpense.notifiedOn.name)} = delivered.value ->> 1
      from json_each(${JSON.stringify(announced)}) as delivered
      where ${recurringExpense.id} = (delivered.value ->> 0) and ${recurringExpense.userId} = ${userId}
    `)
  }
  return { bills: bills.length, delivered, failures }
}
