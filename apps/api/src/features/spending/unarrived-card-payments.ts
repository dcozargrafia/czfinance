import type { Ledger } from '../balances/compute-balances.ts';
import { dueOnAfter } from '../card-statements/statement-dates.ts';

/**
 * What is already recorded as sent to a card and has not reached it: dated ahead, or in transit. The
 * card's cycle only takes from its statement what arrived (`listCardCycles`), and the money leaves the
 * accounts by the transfer itself, so the statement must not ask for it again.
 *
 * A payment that arrives after the next cut belongs to the next statement, and one that leaves after
 * `end` is not on the line, so neither lowers this one.
 */
export function unarrivedCardPaymentsCents(
  transfers: Ledger['transfers'],
  card: { id: string; currency: string; statementDay: number | null; closedOn: string },
  { now, end, dayOf }: { now: Date; end: string; dayOf: (at: Date) => string },
): number {
  // The next cut is the first cut day after this one, as its payment day is the first one after it.
  const nextCutOn = card.statementDay ? dueOnAfter(card.closedOn, card.statementDay) : null;
  return transfers
    .filter((payment) => payment.toCardId === card.id && payment.receivedCurrency === card.currency)
    .filter(({ receivedAt }) => receivedAt === null || receivedAt > now)
    .filter(({ sentAt }) => dayOf(sentAt) <= end)
    .filter(({ sentAt, receivedAt }) => nextCutOn === null || dayOf(receivedAt ?? sentAt) <= nextCutOn)
    .reduce((sum, { receivedAmountCents }) => sum + receivedAmountCents, 0);
}
