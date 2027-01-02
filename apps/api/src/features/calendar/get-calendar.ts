import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, todayIn } from '../../shared/dates';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { card } from '../accounts/account.schema';
import { cardPayments } from '../card-statements/card-payments';
import { listCardCycles } from '../card-statements/list-card-cycles';
import { listExpectedIncomesCents } from '../expected-incomes/list-expected-incomes';
import { lateSince, openDatesIn } from '../expected-incomes/income-schedule';
import { cardProduct, movementCurrency } from '../transactions/card-currency';
import { countedAmount, countedTypeSql } from '../transactions/counted-movement';
import { listRecurringExpenses } from '../recurring-expenses/list-recurring-expenses';
import { requireSettings } from '../settings/get-settings';
import { transactionFilters } from '../transactions/list-transactions';
import { transaction } from '../transactions/transaction.schema';
import { groupByDay, paymentDay, projectDueDates, shiftDay } from './calendar-days';

const MAX_DAYS = 62;

export const getCalendarInput = z
  .object({
    from: isoDate.describe('Inclusive start date, YYYY-MM-DD, user timezone'),
    to: isoDate.describe('Exclusive end date, YYYY-MM-DD, user timezone'),
  })
  .refine(({ from, to }) => from < to && to <= shiftDay(from, MAX_DAYS), {
    message: `from must be before to, at most ${MAX_DAYS} days apart`,
  });

/**
 * Per day of the user's calendar: what was spent and received (per currency), the recurring expenses
 * due, what each credit card still waits for (D16) and the expected incomes that still wait. Transfers
 * and adjustments are not movements, so they never count (D3): paying a card is one of them, so its
 * payments travel apart from what is due.
 */
export async function getCalendar(db: Db, userId: string, locale: Locale, input: z.infer<typeof getCalendarInput>) {
  const { timezone } = await requireSettings(db, userId);
  const today = todayIn(timezone);
  const [rows, recurring, cards, expected] = await Promise.all([
    // The movement filter takes UTC days; one day of margin each side covers any timezone offset.
    db
      .select({
        type: countedTypeSql,
        currency: movementCurrency,
        cents: countedAmount,
        occurredAt: transaction.occurredAt,
      })
      .from(transaction)
      .leftJoin(card, eq(card.id, transaction.cardId))
      .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
      .where(
        and(
          transactionFilters(userId, { from: shiftDay(input.from, -1), to: shiftDay(input.to, 1) }),
          eq(transaction.excluded, false),
        ),
      ),
    listRecurringExpenses(db, userId, locale),
    listCardCycles(db, userId, today, timezone),
    listExpectedIncomesCents(db, userId),
  ]);

  const due = recurring
    .filter((item) => item.active)
    .flatMap((item) => projectDueDates(item, input.from, input.to, today).map((day) => ({ day, ...item })))
    .sort((a, b) => a.day.localeCompare(b.day));

  const payments = cards
    .flatMap((owned) =>
      cardPayments(owned).flatMap(({ closedOn, dueOn, remainingCents }) => {
        const day = paymentDay(dueOn, input.from, input.to, today);
        if (!day) return [];
        const remaining = remainingCents === null ? null : fromCents(remainingCents);
        return [{ day, cardId: owned.id, name: owned.name, currency: owned.currency, closedOn, dueOn, remaining }];
      }),
    )
    .sort((a, b) => a.day.localeCompare(b.day));

  // An answered date says nothing: the income arrived, and is a movement, or it is not coming. A late one
  // waits as an overdue bill does: once, today, in a range that holds today, and on its date in one before.
  const lastDay = shiftDay(input.to, -1);
  const incomes = expected
    .flatMap((income) => {
      const { id, name, currency, amountCents } = income;
      const holdsToday = input.from <= today && today <= lastDay;
      const lateOn = holdsToday ? lateSince(income, today) : null;
      const onTheirDay = openDatesIn(income, holdsToday ? today : input.from, lastDay);
      const dates = [
        ...(lateOn ? [{ day: today, expectedOn: lateOn }] : []),
        ...onTheirDay.map((day) => ({ day, expectedOn: day })),
      ];
      return dates.map((date) => ({
        ...date,
        id,
        name,
        currency,
        amount: fromCents(amountCents),
        late: date.expectedOn < today,
      }));
    })
    .sort((a, b) => a.day.localeCompare(b.day) || a.expectedOn.localeCompare(b.expectedOn));

  return {
    days: groupByDay(
      rows.map((row) => ({ ...row, cents: Number(row.cents) })),
      timezone,
      input.from,
      input.to,
    ),
    due,
    cardPayments: payments,
    incomes,
  };
}
