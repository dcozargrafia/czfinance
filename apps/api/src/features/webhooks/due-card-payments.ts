import { and, desc, eq, getTableName, isNull, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import { startOfDayIn } from '../../shared/day-range';
import { fromCents } from '../../shared/money';
import { card, product } from '../accounts/account.schema';
import { shiftDay } from '../calendar/calendar-days';
import { cardPayments } from '../card-statements/card-payments';
import { cardStatement } from '../card-statements/card-statement.schema';
import { dueOnAfter, lastCutOn, remainingCents } from '../card-statements/statement-dates';
import { transfer } from '../transfers/transfer.schema';
import { cardPaymentNotice } from './card-payment-notice.schema';

/** A card payment inside the lead time, and the channels that still owe its date. */
export type DueCardPayment = {
  cardId: string;
  name: string;
  currency: string;
  dueOn: string;
  /** Null when the statement of the last cut is not recorded. */
  remainingCents: number | null;
  webhookOpen: boolean;
  pushOpen: boolean;
};

/** The channels that announced one payment date. */
export type CardPaymentStamp = { cardId: string; dueOn: string; webhook: boolean; push: boolean };

const statementHistory = alias(cardStatement, 'statement_history');

/**
 * Everything the reminder needs of each credit card, in one statement so it fits in the batch that
 * reads what is due. `listCardCycles` cannot: it reads the statements first to know from when to add
 * up the payments. Here the payments come one by one from the cut's UTC midnight, which is never
 * later than the end of the cut in any timezone, and `dueCardPayments` keeps the ones that count.
 */
export const cardPaymentScan = (db: Db, userId: string, today: string) => {
  const latestStatement = db
    .select({ id: statementHistory.id })
    .from(statementHistory)
    .where(
      and(
        eq(statementHistory.cardId, card.id),
        eq(statementHistory.userId, userId),
        lte(statementHistory.closedOn, today),
      ),
    )
    .orderBy(desc(statementHistory.closedOn))
    .limit(1);
  return db
    .select({
      id: card.id,
      name: card.name,
      currency: product.currency,
      statementDay: card.statementDay,
      dueDay: card.dueDay,
      latest: {
        closedOn: cardStatement.closedOn,
        dueOn: cardStatement.dueOn,
        paymentCents: cardStatement.paymentCents,
      },
      payments: sql<string>`(
        select json_group_array(json_array(${transfer.receivedAt}, ${transfer.receivedAmountCents}))
        from ${transfer}
        where ${transfer.userId} = ${userId}
          and ${transfer.toCardId} = ${card.id}
          and ${transfer.receivedCurrency} = ${product.currency}
          and ${transfer.receivedAt} >= unixepoch(${cardStatement.closedOn}) * 1000
      )`.as('payments'),
      notices: sql<string>`(
        select json_group_array(json_array(${cardPaymentNotice.dueOn}, ${cardPaymentNotice.byWebhook}, ${cardPaymentNotice.byPush}))
        from ${cardPaymentNotice}
        where ${cardPaymentNotice.cardId} = ${card.id}
      )`.as('notices'),
    })
    .from(card)
    .innerJoin(product, eq(product.id, card.productId))
    .leftJoin(cardStatement, eq(cardStatement.id, latestStatement))
    .where(and(eq(card.userId, userId), eq(card.kind, 'credit'), isNull(card.closedAt)));
};

type ScannedCard = Awaited<ReturnType<typeof cardPaymentScan>>[number];

/** The payments that fall due up to `until`, overdue ones included, with the channels still owed. */
export function dueCardPayments(
  cards: ScannedCard[],
  { today, until, timeZone, now }: { today: string; until: string; timeZone: string; now: Date },
): DueCardPayment[] {
  return cards.flatMap(({ id, name, currency, statementDay, dueDay, latest, payments, notices }) => {
    const cut = statementDay ? lastCutOn(today, statementDay) : null;
    const since = latest && startOfDayIn(timeZone, shiftDay(latest.closedOn, 1)).getTime();
    const paidCents = (JSON.parse(payments) as [receivedAt: number, cents: number][])
      .filter(([receivedAt]) => since !== null && receivedAt >= since && receivedAt <= now.getTime())
      .reduce((total, [, cents]) => total + cents, 0);
    const announced = new Map(
      (JSON.parse(notices) as [dueOn: string, byWebhook: number, byPush: number][]).map(
        ([dueOn, byWebhook, byPush]) => [dueOn, { byWebhook, byPush }],
      ),
    );
    return cardPayments({
      lastCutOn: cut,
      dueOn: cut && dueDay ? dueOnAfter(cut, dueDay) : null,
      statement: latest && { ...latest, remainingCents: remainingCents(latest.paymentCents, paidCents) },
      statementMissing: cut !== null && (latest === null || latest.closedOn < cut),
    })
      .filter((payment) => payment.dueOn <= until)
      .map((payment) => ({
        cardId: id,
        name,
        currency,
        dueOn: payment.dueOn,
        remainingCents: payment.remainingCents,
        webhookOpen: !announced.get(payment.dueOn)?.byWebhook,
        pushOpen: !announced.get(payment.dueOn)?.byPush,
      }));
  });
}

/** What a webhook receives about one payment. */
export const cardPaymentPayload = ({ cardId, name, currency, dueOn, remainingCents: cents }: DueCardPayment) => ({
  cardId,
  name,
  amount: cents === null ? null : fromCents(cents),
  currency,
  dueOn,
  statementMissing: cents === null,
});

/**
 * The statement that writes the announced dates, for the batch that stamps the bills. It inserts
 * through `card`, so a card deleted while the calls ran drops its own stamp and not the whole batch.
 */
export function stampCardPayments(db: Db, userId: string, stamps: CardPaymentStamp[]) {
  const name = getTableName(cardPaymentNotice);
  const values = stamps.map(({ cardId, dueOn, webhook, push }) => [cardId, dueOn, webhook ? 1 : 0, push ? 1 : 0]);
  return db.$client
    .prepare(
      `insert into "${name}" (user_id, card_id, due_on, by_webhook, by_push)
       select card.user_id, card.id, sent.value ->> 1, sent.value ->> 2, sent.value ->> 3
       from json_each(?) as sent
       join card on card.id = (sent.value ->> 0) and card.user_id = ?
       where true
       on conflict (card_id, due_on) do update set
         by_webhook = max(by_webhook, excluded.by_webhook),
         by_push = max(by_push, excluded.by_push)`,
    )
    .bind(JSON.stringify(values), userId);
}
