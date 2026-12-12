import { and, eq, gte, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import type { Db } from '../../db'
import { todayIn } from '../../shared/dates'
import { startOfDayIn } from '../../shared/day-range.ts'
import { addMonths, monthBounds, monthOf } from '../../shared/month-range'
import { fromCents } from '../../shared/money'
import { card, product } from '../accounts/account.schema'
import { isSetAside } from '../accounts/is-set-aside'
import { cardProduct, movementAmount, movementCurrency } from '../transactions/card-currency'
import {
  adjustmentsFrom,
  assetsAndLiabilities,
  computeBalancesAt,
  computeBalanceSeries,
  type Balances,
} from '../balances/compute-balances'
import { getLedger } from '../balances/get-balances'
import { shiftDay } from '../calendar/calendar-days.ts'
import { listCardCycles } from '../card-statements/list-card-cycles'
import { listExpectedIncomesCents } from '../expected-incomes/list-expected-incomes'
import { incomeDatesIn } from '../expected-incomes/next-income-date.ts'
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema'
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema'
import { requireSettings } from '../settings/get-settings'
import { transaction } from '../transactions/transaction.schema'
import { billOccurrences } from './bill-occurrences.ts'
import { dailyPaceCents, projectBalances, type ForecastDay } from './forecast'
import { monthSpentCents } from './safe-to-spend'
import { monthPeriod } from './spending-period'

// The destination of a transfer and the product a destination pocket lives in: both are a product.
const toProduct = alias(product, 'to_product')
const parentProduct = alias(product, 'parent_product')

/**
 * What the accounts held at the end of each day of the month so far, then the projected balance of
 * each day until the end of the month, and the day it is lowest. It starts from what
 * the accounts and wallets hold, like safe to spend (design D16). What is known moves the line: the
 * recurring expenses, the credit card statements on their payment day, and the incomes the user expects. What is not known is the
 * user's pace: this month's spending so far, divided by the days elapsed, spent each day after today.
 */
export async function getForecast(db: Db, userId: string, now = new Date()) {
  const settings = await requireSettings(db, userId)
  const currency = settings.primaryCurrency
  const today = todayIn(settings.timezone, now)
  const month = monthPeriod(today)
  const currentMonth = monthOf(today)
  const monthStart = monthBounds(currentMonth).start
  const monthStartAt = startOfDayIn(settings.timezone, monthStart)
  // Installments are capped at 24 months; keep a full extra month at the lower edge.
  const lookbackStart = monthBounds(addMonths(currentMonth, -24)).start

  // The pace is read on every request, summed by the database: a stored average would need a refresh
  // on every write path, while this is one indexed sum. A fixed bill is projected on its own dates,
  // so its movements are left out; a spread expense counts its share of this month, so only those
  // rows are loaded.
  const daysElapsed = Number(today.slice(8))
  const ordinaryQuery = db
    .select({ cents: sql<number>`coalesce(sum(${movementAmount}), 0)` })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, 'expense'),
        eq(movementCurrency, currency),
        isNull(transaction.recurringExpenseId),
        isNull(transaction.installmentMonths),
        gte(transaction.occurredAt, monthStartAt),
        lte(transaction.occurredAt, now),
      ),
    )
  const spreadQuery = db
    .select({
      amountCents: movementAmount,
      months: transaction.installmentMonths,
      occurredAt: transaction.occurredAt,
    })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, 'expense'),
        eq(movementCurrency, currency),
        isNull(transaction.recurringExpenseId),
        isNotNull(transaction.installmentMonths),
        gte(transaction.occurredAt, startOfDayIn(settings.timezone, lookbackStart)),
        lte(transaction.occurredAt, now),
      ),
    )
  const billsQuery = db
    .select({
      startsOn: recurringExpense.startsOn,
      nextDueOn: recurringExpense.nextDueOn,
      frequency: recurringExpense.frequency,
      amountCents: recurringExpense.amountCents,
    })
    .from(recurringExpense)
    .leftJoin(card, eq(card.id, recurringExpense.cardId))
    .where(
      and(
        eq(recurringExpense.userId, userId),
        eq(recurringExpense.active, true),
        eq(recurringExpense.currency, currency),
        or(isNull(recurringExpense.cardId), eq(card.kind, 'debit')),
        lte(recurringExpense.nextDueOn, month.end),
      ),
    )
  // The pending transfers that land in a set-aside account: they take their money out of
  // disponible on the day they fall due, so each row brings the product it lands in and that
  // product's parent for a pocket. A cash wallet destination has no product type, so it never does.
  const transfersQuery = db
    .select({
      amountCents: recurringTransfer.amountCents,
      nextDueOn: recurringTransfer.nextDueOn,
      destinationType: toProduct.type,
      parentType: parentProduct.type,
    })
    .from(recurringTransfer)
    .leftJoin(toProduct, eq(toProduct.id, recurringTransfer.toProductId))
    .leftJoin(parentProduct, eq(parentProduct.id, toProduct.parentProductId))
    .where(
      and(
        eq(recurringTransfer.userId, userId),
        eq(recurringTransfer.active, true),
        eq(recurringTransfer.currency, currency),
        lte(recurringTransfer.nextDueOn, month.end),
      ),
    )
  const [ledger, ordinary, spread, bills, transfers, cards, incomes] = await Promise.all([
    getLedger(db, userId),
    ordinaryQuery,
    spreadQuery,
    billsQuery,
    transfersQuery,
    listCardCycles(db, userId, today, settings.timezone),
    listExpectedIncomesCents(db, userId, today),
  ])

  const assetsOf = (balances: Balances) =>
    assetsAndLiabilities(balances).find((total) => total.currency === currency)?.assetsCents ?? 0
  const startCents = assetsOf(computeBalancesAt({ ...ledger, at: now }))

  // The days already lived, projected in one pass over the sorted ledger; today's is the balance
  // now, where the projection starts. A correction recorded this month counts from the first day,
  // so the line follows what the accounts hold instead of stepping on the day it was written: an
  // adjustment corrects the books, it is not money moving (design D2).
  const historyLedger = adjustmentsFrom(
    { ...ledger, adjustments: ledger.adjustments.filter((adjustment) => adjustment.adjustedAt <= now) },
    monthStartAt,
  )
  const pastDays: string[] = []
  const pastInstants: Date[] = []
  for (let day = monthStart; day < today; day = shiftDay(day, 1)) {
    pastDays.push(day)
    pastInstants.push(new Date(startOfDayIn(settings.timezone, shiftDay(day, 1)).getTime() - 1))
  }
  const pastBalances = computeBalanceSeries(historyLedger, pastInstants)
  const history: { day: string; balanceCents: number }[] = pastDays.map((day, index) => ({
    day,
    balanceCents: assetsOf(pastBalances[index]!),
  }))
  history.push({ day: today, balanceCents: startCents })

  const spentCents = Number(ordinary[0]?.cents ?? 0) + monthSpentCents(spread, settings.timezone, currentMonth)
  const dailyAverageCents = dailyPaceCents(spentCents, daysElapsed)

  const expenseByDay = new Map<string, number>()
  const incomeByDay = new Map<string, number>()
  const add = (map: Map<string, number>, day: string, cents: number) =>
    map.set(day, (map.get(day) ?? 0) + cents)

  for (const bill of bills) {
    for (const occurrence of billOccurrences(bill, today, month.end)) {
      add(expenseByDay, occurrence.day, occurrence.amountCents)
    }
  }

  // A pending transfer into a set-aside account leaves on its due date, and an overdue one leaves
  // today, like an overdue bill: the money stays the user's (patrimonio) but is no longer
  // disponible. A transfer between two products the user can spend from changes neither total, so
  // it does not move the line. A confirmed transfer needs no exclusion here: it writes a `transfer`
  // that the balances already hold, and its path writes no expense, so the pace cannot count it twice.
  for (const transfer of transfers) {
    const destination = transfer.destinationType === null ? null : { type: transfer.destinationType }
    const parent = transfer.parentType === null ? null : { type: transfer.parentType }
    if (!isSetAside(destination, parent)) continue
    const day = transfer.nextDueOn < today ? today : transfer.nextDueOn
    if (day <= month.end) add(expenseByDay, day, transfer.amountCents)
  }

  // What a statement still asks for leaves on its payment day; an overdue one leaves today.
  for (const owned of cards) {
    if (owned.currency !== currency || !owned.statement?.remainingCents) continue
    const day = owned.statement.dueOn < today ? today : owned.statement.dueOn
    if (day <= month.end) add(expenseByDay, day, owned.statement.remainingCents)
  }

  const tomorrow = shiftDay(today, 1)
  for (const income of incomes) {
    if (income.currency !== currency) continue
    for (const day of incomeDatesIn(income.frequency, income.anchorOn, tomorrow, month.end)) {
      add(incomeByDay, day, income.amountCents)
    }
  }

  const days: ForecastDay[] = []
  for (let day = today; day <= month.end; day = shiftDay(day, 1)) {
    days.push({
      day,
      incomeCents: incomeByDay.get(day) ?? 0,
      expenseCents: expenseByDay.get(day) ?? 0,
    })
  }

  const { points, lowest } = projectBalances(startCents, days, { today, dailyCents: dailyAverageCents })
  return {
    currency,
    day: today,
    periodEnd: month.end,
    dailyAverage: fromCents(dailyAverageCents),
    daysElapsed,
    history: history.map((point) => ({ day: point.day, balance: fromCents(point.balanceCents) })),
    days: points.map((point) => ({ day: point.day, balance: fromCents(point.balanceCents) })),
    lowest: lowest ? { day: lowest.day, balance: fromCents(lowest.balanceCents) } : null,
  }
}
