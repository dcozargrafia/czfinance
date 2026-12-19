import { and, eq, gte, isNotNull, isNull, lte, or, sum } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { startOfDayIn } from '../../shared/day-range.ts';
import { addMonths, monthBounds, monthOf } from '../../shared/month-range';
import { fromCents } from '../../shared/money';
import { card, product } from '../accounts/account.schema';
import { isSetAside } from '../accounts/is-set-aside';
import { cardProduct, movementAmount, movementCurrency } from '../transactions/card-currency';
import { assetsAndLiabilities, computeBalancesAt } from '../balances/compute-balances';
import { getLedger } from '../balances/get-balances';
import { listCardCycles } from '../card-statements/list-card-cycles';
import { listExpectedIncomesCents } from '../expected-incomes/list-expected-incomes';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { listGoalsCents } from '../savings-goals/list-goals';
import { savingsContribution } from '../savings-goals/savings-goal.schema';
import { requireSettings } from '../settings/get-settings';
import { transaction } from '../transactions/transaction.schema';
import { incomePeriod } from './income-period';
import {
  billsDueCents,
  goalReservationCents,
  monthSpentCents,
  safeToSpend,
  yearlySetAsideCents,
} from './safe-to-spend';
import { monthPeriod } from './spending-period';

// The destination of a transfer and the product a destination pocket lives in: both are a product.
const toProduct = alias(product, 'to_product');
const parentProduct = alias(product, 'parent_product');
// The same pair for the origin of a transfer: money coming back out of a set-aside product.
const fromProduct = alias(product, 'from_product');
const fromParentProduct = alias(product, 'from_parent_product');

/** The set-aside rule over a row's product type and the type of the product a pocket lives in. */
const setAsideOf = (type: string | null, parentType: string | null) =>
  isSetAside(type === null ? null : { type }, parentType === null ? null : { type: parentType });

/**
 * What the user may spend today, in their primary currency. The money in hand is what the spendable
 * accounts and wallets hold, never what is set aside in a savings or investment product, which stays
 * in patrimonio; a credit card's debt weighs only through the statement payments due before the
 * period ends (design D16). The bills are the recurring expenses still due before the period ends,
 * a pending transfer in or out of a set-aside product moves what is available when it falls due,
 * and the cap is the one the user set for the month.
 */
export async function getSafeToSpend(db: Db, userId: string, now = new Date()) {
  const settings = await requireSettings(db, userId);
  const currency = settings.primaryCurrency;
  const today = todayIn(settings.timezone, now);
  const month = monthPeriod(today);
  const currentMonth = monthOf(today);
  const monthStart = monthBounds(currentMonth).start;
  // Installments are capped at 24 months; keep a full extra month at the lower edge.
  const lookbackStart = monthBounds(addMonths(currentMonth, -24)).start;
  const monthlyExpense = and(
    eq(transaction.userId, userId),
    eq(transaction.type, 'expense'),
    eq(transaction.excluded, false),
    eq(movementCurrency, currency),
    lte(transaction.occurredAt, now),
  );

  const installmentsQuery = db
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
        monthlyExpense,
        isNotNull(transaction.installmentMonths),
        gte(transaction.occurredAt, startOfDayIn(settings.timezone, lookbackStart)),
      ),
    );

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
    );
  // The transfers that move money between the spendable pool and what is set aside: their ends'
  // types decide the direction, so each row brings the product it lands in and its parent for a
  // pocket, and the product it leaves and that one's parent.
  const transfersQuery = db
    .select({
      amountCents: recurringTransfer.amountCents,
      nextDueOn: recurringTransfer.nextDueOn,
      destinationType: toProduct.type,
      destinationParentType: parentProduct.type,
      originType: fromProduct.type,
      originParentType: fromParentProduct.type,
    })
    .from(recurringTransfer)
    .leftJoin(toProduct, eq(toProduct.id, recurringTransfer.toProductId))
    .leftJoin(parentProduct, eq(parentProduct.id, toProduct.parentProductId))
    .leftJoin(fromProduct, eq(fromProduct.id, recurringTransfer.fromProductId))
    .leftJoin(fromParentProduct, eq(fromParentProduct.id, fromProduct.parentProductId))
    .where(
      and(
        eq(recurringTransfer.userId, userId),
        eq(recurringTransfer.active, true),
        eq(recurringTransfer.currency, currency),
      ),
    );
  // The type of every product, with the type of the product a pocket lives in: the set-aside rule
  // reads both, and the balances hold only the product id.
  const productsQuery = db
    .select({ id: product.id, type: product.type, parentType: parentProduct.type })
    .from(product)
    .leftJoin(parentProduct, eq(parentProduct.id, product.parentProductId))
    .where(eq(product.userId, userId));
  // What the user already spent this month. Transfers and adjustments are not expenses (design D3).
  // The month is the calendar month, not the period: a payday in the next month does not move it.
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
    );

  // What each goal received this month: a share already saved this month is not asked for again.
  const savedQuery = db
    .select({ goalId: savingsContribution.goalId, cents: sum(savingsContribution.amountCents) })
    .from(savingsContribution)
    .where(
      and(
        eq(savingsContribution.userId, userId),
        gte(savingsContribution.contributedOn, monthStart),
        lte(savingsContribution.contributedOn, today),
      ),
    )
    .groupBy(savingsContribution.goalId);

  const [incomes, ledger, cards, installments, bills, transfers, products, ordinary, savings, goals] =
    await Promise.all([
      listExpectedIncomesCents(db, userId, today),
      getLedger(db, userId),
      listCardCycles(db, userId, today, settings.timezone),
      installmentsQuery,
      billsQuery,
      transfersQuery,
      productsQuery,
      ordinaryQuery,
      savedQuery,
      listGoalsCents(db, userId, today),
    ]);

  // The period ends at the next payday when there is one before the end of the month.
  const period = incomePeriod(
    today,
    month.end,
    incomes
      .filter((income) => income.currency === currency)
      .map((income) => ({ amountCents: income.amountCents, nextOn: income.nextOn })),
  );
  const balances = computeBalancesAt({ ...ledger, at: now });
  const totals = assetsAndLiabilities(balances).find((total) => total.currency === currency);
  // Disponible is patrimonio minus what is set aside: the money in a savings or investment product
  // (or a pocket under one) stays the user's, but it is not there to spend. A cash wallet has no
  // type, so it is never set aside. Nothing else about the balances changes: the net worth the app
  // shows elsewhere still counts every account.
  const setAsideIds = new Set(
    products.filter((owned) => setAsideOf(owned.type, owned.parentType)).map((owned) => owned.id),
  );
  const setAsideCents = balances.accounts.reduce(
    (total, account) =>
      account.currency === currency && account.ref.type === 'product' && setAsideIds.has(account.ref.id)
        ? total + account.balanceCents
        : total,
    0,
  );
  const spendableCents = (totals?.assetsCents ?? 0) - setAsideCents;
  // An overdue statement still waits to be paid, like an overdue bill.
  const cardPaymentsCents = cards
    .filter((owned) => owned.currency === currency && owned.statement && owned.statement.dueOn <= period.end)
    .reduce((total, owned) => total + owned.statement!.remainingCents, 0);

  const pendingBillsCents = billsDueCents(bills, today, period.end);
  const spentCents = Number(ordinary[0]?.cents ?? 0) + monthSpentCents(installments, settings.timezone, currentMonth);

  // The money already put aside stays in the accounts, so it is in the money in hand: it has to be
  // held back in full, not just this month's share. A yearly bill holds the twelfths its cycle has
  // earned so far. An active savings goal holds what it already has, plus any remaining monthly
  // share. A yearly bill due before the period ends is a pending bill above, so it is not held twice.
  const savedThisMonth = new Map(savings.map((row) => [row.goalId, Number(row.cents ?? 0)]));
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
            targetCents: goal.targetCents,
            contributedCents: goal.contributedCents,
            contributedThisMonthCents: savedThisMonth.get(goal.id) ?? 0,
            monthsLeft: goal.monthsLeft,
          }),
        0,
      );

  // A transfer moves money between the spendable pool and what is set aside: it lowers disponible
  // when it lands on a set-aside product and raises it when it comes out of one into a spendable
  // product. It counts once, on a due date still ahead or already passed and waiting to be
  // confirmed, like an overdue bill. A cash wallet has no product type, so it is never set aside,
  // and a transfer between two products of the same side changes nothing.
  const pendingTransfersCents = transfers
    .filter((transfer) => transfer.nextDueOn <= period.end)
    .reduce((total, transfer) => {
      const originSetAside = setAsideOf(transfer.originType, transfer.originParentType);
      const destinationSetAside = setAsideOf(transfer.destinationType, transfer.destinationParentType);
      if (originSetAside === destinationSetAside) return total;
      return total + (destinationSetAside ? transfer.amountCents : -transfer.amountCents);
    }, 0);

  const result = safeToSpend({
    availableCents: spendableCents,
    pendingBillsCents,
    pendingTransfersCents,
    cardPaymentsCents,
    setAsidesCents,
    spentCents,
    targetCents: settings.spendingTargetCents,
    daysLeft: period.daysLeft,
  });

  return {
    currency,
    day: today,
    periodEnd: period.end,
    daysLeft: result.daysLeft,
    available: fromCents(spendableCents),
    // What the user keeps aside: in patrimonio, never in disponible.
    setAside: fromCents(setAsideCents),
    setAsideCents,
    expectedIncome: fromCents(period.expectedCents),
    // Keep the response field for existing clients, but installments no longer adjust cash.
    futureInstallments: 0,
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
  };
}
