import { and, eq, gte, isNotNull, isNull, lt, or, sum } from 'drizzle-orm'
import type { Db } from '../../db'
import { todayIn } from '../../shared/dates'
import { startOfDayIn } from '../../shared/day-range.ts'
import { fromCents, toCents } from '../../shared/money'
import { card } from '../accounts/account.schema'
import { cardProduct, movementAmount, movementCurrency } from '../accounts/card-currency'
import { assetsAndLiabilities } from '../balances/compute-balances'
import { getBalances } from '../balances/get-balances'
import { shiftDay } from '../calendar/calendar-days.ts'
import { listCardCycles } from '../card-statements/list-card-cycles'
import { listExpectedIncomes } from '../expected-incomes/list-expected-incomes'
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema'
import { listGoals } from '../savings-goals/list-goals'
import { savingsContribution } from '../savings-goals/savings-goal.schema'
import { requireSettings } from '../settings/get-settings'
import { transaction } from '../transactions/transaction.schema'
import { futureShares, monthOf, monthsBetween } from '../transactions/installments'
import { incomePeriod } from './income-period'
import {
  billsDueCents,
  goalReservationCents,
  monthSpentCents,
  safeToSpend,
  yearlySetAsideCents,
} from './safe-to-spend'
import { monthPeriod } from './spending-period'

/**
 * What the user may spend today, in their primary currency. The money in hand is what the accounts
 * and wallets hold; a credit card's debt weighs only through the statement payments due before the
 * period ends (design D16). The bills are the recurring expenses still due before the period ends,
 * and the cap is the one the user set for the month.
 */
export async function getSafeToSpend(db: Db, userId: string) {
  const settings = await requireSettings(db, userId)
  const currency = settings.primaryCurrency
  const today = todayIn(settings.timezone)
  const month = monthPeriod(today)
  const currentMonth = today.slice(0, 7)
  const monthStart = `${currentMonth}-01`
  const tomorrowStart = startOfDayIn(settings.timezone, shiftDay(today, 1))
  const [year, localMonth] = currentMonth.split('-').map(Number) as [number, number]
  // Installments are capped at 24 months; keep a full extra month at the lower edge.
  const lookbackStart = new Date(Date.UTC(year - 2, localMonth - 1, 1)).toISOString().slice(0, 10)
  const monthlyExpense = and(
    eq(transaction.userId, userId),
    eq(transaction.type, 'expense'),
    eq(movementCurrency, currency),
    lt(transaction.occurredAt, startOfDayIn(settings.timezone, shiftDay(month.end, 1))),
  )

  const installmentsQuery = db
    .select({
      amountCents: movementAmount,
      months: transaction.installmentMonths,
      occurredAt: transaction.occurredAt,
      cardId: transaction.cardId,
      cardKind: card.kind,
    })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
    .where(
      and(
        monthlyExpense,
        isNotNull(transaction.installmentMonths),
        gte(transaction.occurredAt, startOfDayIn(settings.timezone, lookbackStart)),
      ),
    )

  // The bills still to be paid: every occurrence before the period ends, plus an overdue bill,
  // whose date still waits to be confirmed. Credit card bills affect cash through statements.
  const billsQuery = db
    .select({
      amountCents: recurringExpense.amountCents,
      startsOn: recurringExpense.startsOn,
      nextDueOn: recurringExpense.nextDueOn,
      frequency: recurringExpense.frequency,
    })
    .from(recurringExpense)
    .leftJoin(card, eq(card.id, recurringExpense.cardId))
    .where(
      and(
        eq(recurringExpense.userId, userId),
        eq(recurringExpense.active, true),
        eq(recurringExpense.currency, currency),
        or(isNull(recurringExpense.cardId), eq(card.kind, 'debit')),
      ),
    )
  // What the user already spent this month. Transfers and adjustments are not expenses (design D3).
  // The month is the calendar month, not the period: a payday in the next month does not move it.
  // Future-dated expenses within this month still count toward the target.
  const ordinaryQuery = db
    .select({ cents: sum(movementAmount) })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
    .where(
      and(
        monthlyExpense,
        isNull(transaction.installmentMonths),
        gte(transaction.occurredAt, startOfDayIn(settings.timezone, monthStart)),
      ),
    )

  // What each goal received this month: a share already saved this month is not asked for again.
  const savedQuery = db
    .select({ goalId: savingsContribution.goalId, cents: sum(savingsContribution.amountCents) })
    .from(savingsContribution)
    .where(and(eq(savingsContribution.userId, userId), gte(savingsContribution.contributedOn, monthStart)))
    .groupBy(savingsContribution.goalId)

  const [incomes, balances, cards, installments, bills, ordinary, savings, goals] = await Promise.all([
    listExpectedIncomes(db, userId, today),
    getBalances(db, userId),
    listCardCycles(db, userId, today, settings.timezone),
    installmentsQuery,
    billsQuery,
    ordinaryQuery,
    savedQuery,
    listGoals(db, userId, today),
  ])

  // The period ends at the next payday when there is one before the end of the month.
  const period = incomePeriod(
    today,
    month.end,
    incomes
      .filter((income) => income.currency === currency)
      .map((income) => ({ amountCents: toCents(income.amount), nextOn: income.nextOn })),
  )
  const totals = assetsAndLiabilities(balances).find((total) => total.currency === currency)
  const inHandCents = totals?.assetsCents ?? 0
  // An overdue statement still waits to be paid, like an overdue bill.
  const cardPaymentsCents = cards
    .filter((owned) => owned.currency === currency && owned.statement && owned.statement.dueOn <= period.end)
    .reduce((total, owned) => total + owned.statement!.remainingCents, 0)

  // Future shares only give back money already taken from cash or debit, not credit card charges.
  const futureCents = installments.reduce((total, item) => {
    if (item.occurredAt >= tomorrowStart || (item.cardId !== null && item.cardKind !== 'debit')) return total
    return (
      total +
      futureShares(
        item.amountCents,
        item.months!,
        monthsBetween(monthOf(item.occurredAt, settings.timezone), currentMonth),
      )
    )
  }, 0)
  const pendingBillsCents = billsDueCents(bills, today, period.end)
  const spentCents = Number(ordinary[0]?.cents ?? 0) + monthSpentCents(installments, settings.timezone, currentMonth)

  // The money already put aside stays in the accounts, so it is in the money in hand: it has to be
  // held back in full, not just this month's share. A yearly bill holds the twelfths its cycle has
  // earned so far; a savings goal not yet reached holds what it already has, plus what this month's share still lacks. One yearly
  // bill due before the period ends is a pending bill above, so it is not held twice.
  const savedThisMonth = new Map(savings.map((row) => [row.goalId, Number(row.cents ?? 0)]))
  const setAsidesCents =
    yearlySetAsideCents(
      bills.filter((bill) => bill.frequency === 'yearly'),
      period.end,
      currentMonth,
    ) +
    goals
      .filter((goal) => goal.currency === currency)
      .reduce(
        (total, goal) =>
          total +
          goalReservationCents({
            targetCents: toCents(goal.target),
            contributedCents: toCents(goal.contributed),
            contributedThisMonthCents: savedThisMonth.get(goal.id) ?? 0,
            monthsLeft: goal.monthsLeft,
          }),
        0,
      )

  const result = safeToSpend({
    // The money in hand, plus what arrives before the period ends, plus the months of a spread
    // expense that have not come yet.
    availableCents: inHandCents + period.expectedCents + futureCents,
    pendingBillsCents,
    cardPaymentsCents,
    setAsidesCents,
    spentCents,
    targetCents: settings.spendingTargetCents,
    daysLeft: period.daysLeft,
  })

  return {
    currency,
    day: today,
    periodEnd: period.end,
    daysLeft: result.daysLeft,
    available: fromCents(inHandCents),
    expectedIncome: fromCents(period.expectedCents),
    futureInstallments: fromCents(futureCents),
    pendingBills: fromCents(pendingBillsCents),
    cardPayments: fromCents(cardPaymentsCents),
    setAsides: fromCents(setAsidesCents),
    free: fromCents(result.freeCents),
    daily: fromCents(result.dailyCents),
    target: settings.spendingTargetCents === null ? null : fromCents(settings.spendingTargetCents),
    targetDaily: result.targetDailyCents === null ? null : fromCents(result.targetDailyCents),
    allowed: fromCents(result.allowedCents),
    cappedByTarget: result.cappedByTarget,
    cards: cards.map(({ cycleChargesCents, statement, ...owned }) => ({
      ...owned,
      cycleCharges: fromCents(cycleChargesCents),
      statement: statement && {
        closedOn: statement.closedOn,
        dueOn: statement.dueOn,
        payment: fromCents(statement.paymentCents),
        paid: fromCents(statement.paidCents),
        remaining: fromCents(statement.remainingCents),
      },
    })),
  }
}
