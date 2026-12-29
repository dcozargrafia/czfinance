import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { fromCents } from '../../shared/money';
import { requireSettings } from '../settings/get-settings';
import { cardPayments } from './card-payments';
import { listCardCycles } from './list-card-cycles';

/** Where each of the user's credit cards stands in its cycle, as the web app and the agents read it. */
export async function getCardCycles(db: Db, userId: string) {
  const { timezone } = await requireSettings(db, userId);
  const cycles = await listCardCycles(db, userId, todayIn(timezone), timezone);
  return cycles.map(({ cycleChargesCents, statement, ...card }) => ({
    ...card,
    cycleCharges: fromCents(cycleChargesCents),
    payments: cardPayments({ ...card, statement }).map(({ closedOn, dueOn, remainingCents }) => ({
      closedOn,
      dueOn,
      remaining: remainingCents === null ? null : fromCents(remainingCents),
    })),
    statement: statement && {
      closedOn: statement.closedOn,
      dueOn: statement.dueOn,
      payment: fromCents(statement.paymentCents),
      paid: fromCents(statement.paidCents),
      remaining: fromCents(statement.remainingCents),
    },
  }));
}
