import { and, eq, gte, isNotNull, isNull, lt, sum } from 'drizzle-orm'
import type { Db } from '../../db'
import { todayIn } from '../../shared/dates'
import { startOfDayIn } from '../../shared/day-range.ts'
import { fromCents } from '../../shared/money'
import { card } from '../accounts/account.schema'
import { cardProduct, movementAmount, movementCurrency } from '../transactions/card-currency'
import { requireSettings } from '../settings/get-settings'
import { monthOf, monthsBetween, shareInMonth } from '../transactions/installments'
import { transaction } from '../transactions/transaction.schema'
import { budget } from './budget.schema'
import { budgetProgress } from './budget-progress'

export type BudgetView = {
  id: string
  categoryId: string
  currency: string
  /** What the category may spend in a month. */
  limit: number
  /** What was already spent in it this month. */
  spent: number
  /** What is left of the limit; negative when the limit is gone. */
  left: number
  /** How much of the limit is used. It can go past one. */
  ratio: number
  /** True when the limit is close. */
  close: boolean
}

/** The budgets of the user, with what each category has spent this month. */
export async function listBudgets(db: Db, userId: string): Promise<BudgetView[]> {
  const settings = await requireSettings(db, userId)
  const budgets = await db.select().from(budget).where(eq(budget.userId, userId))
  if (budgets.length === 0) return []

  const today = todayIn(settings.timezone)
  const currentMonth = today.slice(0, 7)
  const monthStart = `${today.slice(0, 8)}01`
  // The month ends where the next one starts, on the user's clock: a movement dated next month
  // belongs to that month's budget, never this one.
  const [year, month] = monthStart.split('-').map(Number) as [number, number]
  const nextMonthStart = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10)
  // Installments are capped at 24 months; keep a full extra month at the lower edge.
  const lookbackStart = new Date(Date.UTC(year - 2, month - 1, 1)).toISOString().slice(0, 10)
  // The expenses of the month itself, plus every spread expense that still owes this month a share:
  // a purchase of 600,000 over six months weighs 100,000 on each of those months. A foreign card
  // charge counts its value in the card's currency, the same one its debt sits in.
  const matchingBudget = and(
    eq(budget.userId, userId),
    eq(budget.categoryId, transaction.categoryId),
    eq(budget.currency, movementCurrency),
  )
  const expenseBeforeMonthEnd = and(
    eq(transaction.userId, userId),
    eq(transaction.type, 'expense'),
    eq(transaction.excluded, false),
    lt(transaction.occurredAt, startOfDayIn(settings.timezone, nextMonthStart)),
  )
  const [ordinary, installments] = await Promise.all([
    db
      .select({ categoryId: budget.categoryId, currency: budget.currency, cents: sum(movementAmount) })
      .from(transaction)
      .leftJoin(card, eq(card.id, transaction.cardId))
      .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
      .innerJoin(budget, matchingBudget)
      .where(
        and(
          expenseBeforeMonthEnd,
          isNull(transaction.installmentMonths),
          gte(transaction.occurredAt, startOfDayIn(settings.timezone, monthStart)),
        ),
      )
      .groupBy(budget.categoryId, budget.currency),
    db
      .select({
        categoryId: budget.categoryId,
        currency: budget.currency,
        amountCents: movementAmount,
        months: transaction.installmentMonths,
        occurredAt: transaction.occurredAt,
      })
      .from(transaction)
      .leftJoin(card, eq(card.id, transaction.cardId))
      .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
      .innerJoin(budget, matchingBudget)
      .where(
        and(
          expenseBeforeMonthEnd,
          isNotNull(transaction.installmentMonths),
          gte(transaction.occurredAt, startOfDayIn(settings.timezone, lookbackStart)),
        ),
      ),
  ])
  const totals = new Map(ordinary.map((row) => [`${row.categoryId}|${row.currency}`, Number(row.cents ?? 0)]))
  for (const item of installments) {
    const key = `${item.categoryId}|${item.currency}`
    const elapsed = monthsBetween(monthOf(item.occurredAt, settings.timezone), currentMonth)
    totals.set(key, (totals.get(key) ?? 0) + shareInMonth(item.amountCents, item.months, elapsed))
  }
  return budgets.map((row) => {
    const progress = budgetProgress(row.amountCents, totals.get(`${row.categoryId}|${row.currency}`) ?? 0)
    return {
      id: row.id,
      categoryId: row.categoryId,
      currency: row.currency,
      limit: fromCents(row.amountCents),
      spent: fromCents(progress.spentCents),
      left: fromCents(progress.leftCents),
      ratio: progress.ratio,
      close: progress.close,
    }
  })
}
