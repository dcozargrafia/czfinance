import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import { startOfDayIn } from '../../shared/day-range.ts';
import { card, product } from '../accounts/account.schema';
import { cardProduct, movementAmount, movementCurrency } from '../transactions/card-currency';
import { shiftDay } from '../calendar/calendar-days.ts';
import { transaction } from '../transactions/transaction.schema';
import { transfer } from '../transfers/transfer.schema';
import { cardStatement } from './card-statement.schema';
import { dueOnAfter, lastCutOn, remainingCents } from './statement-dates';

const statementHistory = alias(cardStatement, 'statement_history');

// One bind for all cards, with a distinct UTC cutoff for each card.
const cutoffRows = (rows: [cardId: string, currency: string, since: number][]) =>
  sql`json_each(${JSON.stringify(rows)}) as cutoffs`;
const cutoffCardId = sql`json_extract(cutoffs.value, '$[0]')`;
const cutoffCurrency = sql`json_extract(cutoffs.value, '$[1]')`;
const cutoffSince = sql`json_extract(cutoffs.value, '$[2]')`;

export type CardCycle = {
  id: string;
  name: string;
  currency: string;
  statementDay: number | null;
  dueDay: number | null;
  /** The last cut; null when the card has no cut day. */
  lastCutOn: string | null;
  /** The payment day of the last cut; null without a cut or payment day. */
  dueOn: string | null;
  /** What the card was charged since the last cut: it goes on the next statement. */
  cycleChargesCents: number;
  /** The latest statement the user recorded, and what it still asks for. */
  statement: {
    closedOn: string;
    dueOn: string;
    paymentCents: number;
    paidCents: number;
    remainingCents: number;
  } | null;
  /** True when the last cut has passed and its statement is not recorded yet. */
  statementMissing: boolean;
};

/**
 * Where each credit card stands in its cycle (design D16): its last cut, what was charged since,
 * and the latest statement with what is left to pay. A payment is a transfer that reached the card
 * in its own currency after the statement's cut; one made before the cut is already in the
 * statement.
 */
export async function listCardCycles(
  db: Db,
  userId: string,
  today: string,
  timeZone: string,
  now = new Date(),
): Promise<CardCycle[]> {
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
  const cards = await db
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
    })
    .from(card)
    .innerJoin(product, eq(product.id, card.productId))
    .leftJoin(cardStatement, eq(cardStatement.id, latestStatement))
    .where(and(eq(card.userId, userId), eq(card.kind, 'credit'), isNull(card.closedAt)));
  if (cards.length === 0) return [];

  const cycles = cards.map(({ latest, ...owned }) => ({
    owned,
    latest,
    cut: owned.statementDay ? lastCutOn(today, owned.statementDay) : null,
  }));
  const since = (day: string) => startOfDayIn(timeZone, shiftDay(day, 1)).getTime();
  const chargeCutoffs = cutoffRows(
    cycles.flatMap(({ owned, cut }) => (cut ? [[owned.id, owned.currency, since(cut)]] : [])),
  );
  const paymentCutoffs = cutoffRows(
    cycles.flatMap(({ owned, latest }) => (latest ? [[owned.id, owned.currency, since(latest.closedOn)]] : [])),
  );

  // Drive both range lookups from the cutoffs, so SQLite can seek into each card's history.
  const [charges, payments] = await Promise.all([
    db
      .select({
        cardId: transaction.cardId,
        cents: sql<number>`sum(${movementAmount})`,
      })
      .from(chargeCutoffs)
      .crossJoin(transaction)
      .leftJoin(card, eq(card.id, transaction.cardId))
      .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
      .where(
        and(
          eq(transaction.userId, userId),
          eq(transaction.cardId, cutoffCardId),
          eq(transaction.type, 'expense'),
          eq(movementCurrency, cutoffCurrency),
          gte(transaction.occurredAt, cutoffSince),
        ),
      )
      .groupBy(transaction.cardId),
    db
      .select({
        cardId: transfer.toCardId,
        cents: sql<number>`sum(${transfer.receivedAmountCents})`,
      })
      .from(paymentCutoffs)
      .crossJoin(transfer)
      .where(
        and(
          eq(transfer.userId, userId),
          eq(transfer.toCardId, cutoffCardId),
          eq(transfer.receivedCurrency, cutoffCurrency),
          gte(transfer.receivedAt, cutoffSince),
          lte(transfer.receivedAt, now),
        ),
      )
      .groupBy(transfer.toCardId),
  ]);
  const chargesByCard = new Map(charges.map(({ cardId, cents }) => [cardId, Number(cents)]));
  const paymentsByCard = new Map(payments.map(({ cardId, cents }) => [cardId, Number(cents)]));

  return cycles.map(({ owned, latest, cut }) => {
    const paidCents = paymentsByCard.get(owned.id) ?? 0;
    return {
      ...owned,
      lastCutOn: cut,
      dueOn: cut && owned.dueDay ? dueOnAfter(cut, owned.dueDay) : null,
      cycleChargesCents: chargesByCard.get(owned.id) ?? 0,
      statement: latest && { ...latest, paidCents, remainingCents: remainingCents(latest.paymentCents, paidCents) },
      statementMissing: cut !== null && (latest === null || latest.closedOn < cut),
    };
  });
}
