import { and, eq, gte, isNull, lt, lte, or } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { startOfDayIn } from '../../shared/day-range.ts';
import { monthBounds, monthOf } from '../../shared/month-range';
import { fromCents } from '../../shared/money';
import { card } from '../accounts/account.schema';
import {
  adjustmentsFrom,
  assetsAndLiabilities,
  computeBalancesAt,
  computeBalanceSeries,
  type Balances,
} from '../balances/compute-balances';
import { getLedger } from '../balances/get-balances';
import { shiftDay } from '../calendar/calendar-days.ts';
import { listCardCycles } from '../card-statements/list-card-cycles';
import { uncountedCardPayments } from '../card-statements/uncounted-card-payments.ts';
import { listExpectedIncomesCents } from '../expected-incomes/list-expected-incomes';
import { lateSince, openDatesIn } from '../expected-incomes/income-schedule.ts';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { requireSettings } from '../settings/get-settings';
import { transaction } from '../transactions/transaction.schema';
import { billOccurrences } from './bill-occurrences.ts';
import { projectBalances } from './forecast';
import { normalWeekPaceCents, PACE_WEEKS } from './normal-week.ts';
import { unarrivedCardPaymentsCents } from './unarrived-card-payments.ts';

/** How many days after today the forecast covers, whatever the day of the month (#249). */
export const FORECAST_DAYS = 30;

/**
 * What the accounts held at the end of each day of the month so far, then the projected balance of
 * today and each of the next 30 days, and the day it is lowest. It starts from what the accounts
 * and wallets hold, every account included (design D16), so a transfer between the user's own
 * accounts — savings included — never moves the line: only money arriving or leaving the accounts
 * does. What is known moves it: the movements already recorded with a date ahead, the recurring
 * expenses, the credit card statements on their payment day, and the incomes the user expects. What is not known is the user's pace: what a normal
 * week costs them (`normal-week.ts`), spent each day after today.
 */
export async function getForecast(db: Db, userId: string, now = new Date()) {
  const settings = await requireSettings(db, userId);
  const currency = settings.primaryCurrency;
  const today = todayIn(settings.timezone, now);
  const { start: monthStart } = monthBounds(monthOf(today));
  const periodEnd = shiftDay(today, FORECAST_DAYS);
  const monthStartAt = startOfDayIn(settings.timezone, monthStart);
  const paceStart = shiftDay(today, -7 * PACE_WEEKS);

  // The pace is read on every request: a stored one would need a refresh on every write path (D1).
  // Only everyday money that left the accounts counts. A fixed bill is projected on its own dates,
  // and a credit card weighs through its statement (D16). A purchase spread for budgeting counts
  // whole, in the week it was paid: that is when the money left. A refund does not lower it, unlike every
  // other spending figure: the median already ignores a large purchase, so its refund would only make it
  // too low.
  const everydayQuery = db
    .select({ amountCents: transaction.amountCents, occurredAt: transaction.occurredAt })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, 'expense'),
        eq(transaction.excluded, false),
        eq(transaction.currency, currency),
        isNull(transaction.recurringExpenseId),
        or(isNull(transaction.cardId), eq(card.kind, 'debit')),
        gte(transaction.occurredAt, startOfDayIn(settings.timezone, paceStart)),
        lt(transaction.occurredAt, startOfDayIn(settings.timezone, today)),
      ),
    );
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
        lte(recurringExpense.nextDueOn, periodEnd),
      ),
    );
  const [ledger, everyday, bills, cards, incomes] = await Promise.all([
    getLedger(db, userId),
    everydayQuery,
    billsQuery,
    listCardCycles(db, userId, today, settings.timezone, now),
    listExpectedIncomesCents(db, userId),
  ]);

  const assetsOf = (balances: Balances) =>
    assetsAndLiabilities(balances).find((total) => total.currency === currency)?.assetsCents ?? 0;
  const balancesNow = computeBalancesAt({ ...ledger, at: now });
  const startCents = assetsOf(balancesNow);

  // The days already lived, projected in one pass over the sorted ledger; today's is the balance
  // now, where the projection starts. A correction recorded this month counts from the first day,
  // so the line follows what the accounts hold instead of stepping on the day it was written: an
  // adjustment corrects the books, it is not money moving (design D2).
  const ledgerWithoutLaterFixes = {
    ...ledger,
    adjustments: ledger.adjustments.filter((adjustment) => adjustment.adjustedAt <= now),
  };
  const historyLedger = adjustmentsFrom(ledgerWithoutLaterFixes, monthStartAt);
  const endOfDay = (day: string) => new Date(startOfDayIn(settings.timezone, shiftDay(day, 1)).getTime() - 1);
  const pastDays: string[] = [];
  const pastInstants: Date[] = [];
  for (let day = monthStart; day < today; day = shiftDay(day, 1)) {
    pastDays.push(day);
    pastInstants.push(endOfDay(day));
  }
  const pastBalances = computeBalanceSeries(historyLedger, pastInstants);
  const history: { day: string; balanceCents: number }[] = pastDays.map((day, index) => ({
    day,
    balanceCents: assetsOf(pastBalances[index]!),
  }));
  history.push({ day: today, balanceCents: startCents });

  // The first day money left the accounts says how many weeks there are to judge by. The ledger is
  // already loaded, so finding it costs no read.
  const creditCards = new Set(ledger.cards.filter((owned) => owned.kind === 'credit').map((owned) => owned.id));
  const firstExpenseAt = ledger.transactions
    .filter((movement) => movement.type === 'expense' && movement.currency === currency)
    .filter((movement) => !movement.cardId || !creditCards.has(movement.cardId))
    .reduce<Date | null>((first, { occurredAt }) => (first && first <= occurredAt ? first : occurredAt), null);
  const paceCents = normalWeekPaceCents(
    everyday.map(({ amountCents, occurredAt }) => ({ day: todayIn(settings.timezone, occurredAt), amountCents })),
    firstExpenseAt && todayIn(settings.timezone, firstExpenseAt),
    today,
  );

  const expenseByDay = new Map<string, number>();
  const incomeByDay = new Map<string, number>();
  const add = (map: Map<string, number>, day: string, cents: number) => map.set(day, (map.get(day) ?? 0) + cents);

  // A movement recorded with a date ahead moves the line on the day it changes what the accounts hold,
  // one later today included: the balance now does not have it yet. The bill it paid is already settled.
  const days: string[] = [];
  for (let day = today; day <= periodEnd; day = shiftDay(day, 1)) days.push(day);
  let heldCents = startCents;
  computeBalanceSeries(ledgerWithoutLaterFixes, days.map(endOfDay)).forEach((balances, index) => {
    const movedCents = assetsOf(balances) - heldCents;
    add(movedCents > 0 ? incomeByDay : expenseByDay, days[index]!, Math.abs(movedCents));
    heldCents += movedCents;
  });

  for (const bill of bills) {
    for (const occurrence of billOccurrences(bill, today, periodEnd)) {
      add(expenseByDay, occurrence.day, occurrence.amountCents);
    }
  }

  // What a statement still asks for leaves on its payment day; an overdue one leaves today. A payment
  // already recorded that has not reached the card leaves by itself, on its own day.
  for (const owned of cards) {
    if (owned.currency !== currency || !owned.statement?.remainingCents) continue;
    const { closedOn, dueOn, remainingCents } = owned.statement;
    const onItsWayCents = unarrivedCardPaymentsCents(
      ledger.transfers,
      { ...owned, closedOn },
      { now, end: periodEnd, dayOf: (at) => todayIn(settings.timezone, at) },
    );
    const day = dueOn < today ? today : dueOn;
    if (day <= periodEnd) add(expenseByDay, day, Math.max(0, remainingCents - onItsWayCents));
  }

  const debtOf = new Map(balancesNow.creditCards.map((owed) => [owed.ref.id, owed.totalCents]));
  const uncounted = cards
    .filter((owned) => owned.currency === currency)
    .flatMap((owned) => uncountedCardPayments(owned, debtOf.get(owned.id) ?? 0, periodEnd))
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn));

  // An income waits until the user says what happened to it. One expected today still counts today; a late
  // one does not, because it may never come, and counting it would hide the day the money runs out (#247).
  const expected = incomes.filter((income) => income.currency === currency);
  for (const income of expected)
    for (const day of openDatesIn(income, today, periodEnd)) add(incomeByDay, day, income.amountCents);
  const late = expected
    .flatMap((income) => {
      const expectedOn = lateSince(income, today);
      return expectedOn
        ? [{ id: income.id, name: income.name, amount: fromCents(income.amountCents), expectedOn }]
        : [];
    })
    .sort((a, b) => a.expectedOn.localeCompare(b.expectedOn));

  const forecastDays = days.map((day) => ({
    day,
    incomeCents: incomeByDay.get(day) ?? 0,
    expenseCents: expenseByDay.get(day) ?? 0,
  }));

  const { points, lowest } = projectBalances(startCents, forecastDays, { today, dailyCents: paceCents ?? 0 });
  return {
    currency,
    day: today,
    periodEnd,
    // Null until there are weeks enough to know it: the line then moves by what is known alone.
    dailyPace: paceCents === null ? null : fromCents(paceCents),
    history: history.map((point) => ({ day: point.day, balance: fromCents(point.balanceCents) })),
    days: points.map((point) => ({ day: point.day, balance: fromCents(point.balanceCents) })),
    // What the line leaves out because nobody knows its amount: the reader has to be told (D16).
    uncountedCardPayments: uncounted,
    // Expected before today and nobody said whether they came: not on the line either.
    lateIncomes: late,
    lowest: lowest ? { day: lowest.day, balance: fromCents(lowest.balanceCents) } : null,
  };
}
