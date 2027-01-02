import { and, eq, gte, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { startOfDayIn } from '../../shared/day-range';
import { AppError } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import { card, cashWallet, product } from '../accounts/account.schema';
import type { ResolvedSource } from '../accounts/source';
import { shiftDay } from '../recurring-expenses/bill-match';
import type { MovementFingerprint } from '../transactions/duplicate';
import { transaction } from '../transactions/transaction.schema';
import { isFromBank, joinedFields, lineSide, parseBankLines, sideTaken, type BankLine } from './bank-lines';
import { movementsOf } from './converted-movements';
import { TRANSFER_WINDOW_DAYS, type TransferCandidate, type TransferLeg } from './transfer-match';
import { transfer } from './transfer.schema';

type Movement = typeof transaction.$inferSelect;

/** What a line of the statement may be: a side of a recorded transfer, or the payment of a card with its other movement. */
export type SourceLeg = TransferLeg & {
  /** The name of the source on the other side. */
  other: string;
  /** The day the user recorded it. */
  on: string;
  /** The side is an arrival still in transit: joining it receives the transfer. */
  inTransit: boolean;
} & ({ transfer: typeof transfer.$inferSelect; payment: null } | { transfer: null; payment: Movement });

/** The days a batch covers, first and last. */
type Days = { first: string; last: string };

const fromProduct = alias(product, 'from_product');
const fromWallet = alias(cashWallet, 'from_wallet');
const toProduct = alias(product, 'to_product');
const toWallet = alias(cashWallet, 'to_wallet');

/** The window a batch can match in, as instants. */
const windowOf = (timeZone: string, { first, last }: Days) => ({
  start: startOfDayIn(timeZone, shiftDay(first, -TRANSFER_WINDOW_DAYS)),
  end: startOfDayIn(timeZone, shiftDay(last, TRANSFER_WINDOW_DAYS + 1)),
});

const isOrigin = (ref: ResolvedSource['ref']) => {
  if (ref.type === 'card') return sql`false`;
  return eq(ref.type === 'product' ? transfer.fromProductId : transfer.fromCashWalletId, ref.id);
};

const isDestination = ({ type, id }: ResolvedSource['ref']) => {
  if (type === 'card') return eq(transfer.toCardId, id);
  return eq(type === 'product' ? transfer.toProductId : transfer.toCashWalletId, id);
};

/**
 * The transfers of a source near a batch, in one query: the sides that wait for the bank's line, and the
 * lines they already have, which a statement imported again repeats. A line can be far from its
 * transfer (two movements merged by hand, a date edited since), so it is looked up by its own day.
 */
export function transferLegsQuery(db: Db, userId: string, source: ResolvedSource, timeZone: string, days: Days) {
  const { start, end } = windowOf(timeZone, days);
  const near = (column: typeof transfer.sentAt | typeof transfer.receivedAt) =>
    and(gte(column, start), lt(column, end));
  return (
    db
      .select({
        transfer,
        leaves: sql<number>`${isOrigin(source.ref)}`,
        // The fee and the FX difference are entries of their own: with them it is what left the origin.
        linkedCents: sql<number>`(
        select coalesce(sum(case ${transaction.type} when 'expense' then ${transaction.amountCents} else -${transaction.amountCents} end), 0)
        from ${transaction} where ${transaction.transferId} = ${transfer.id} and ${transaction.userId} = ${userId}
      )`,
        from: sql<string>`coalesce(${fromProduct.name}, ${fromWallet.name})`,
        to: sql<string>`coalesce(${toProduct.name}, ${toWallet.name}, ${card.name})`,
      })
      .from(transfer)
      // Every join hangs off an id of the user's own transfer.
      .leftJoin(fromProduct, eq(fromProduct.id, transfer.fromProductId))
      .leftJoin(fromWallet, eq(fromWallet.id, transfer.fromCashWalletId))
      .leftJoin(toProduct, eq(toProduct.id, transfer.toProductId))
      .leftJoin(toWallet, eq(toWallet.id, transfer.toCashWalletId))
      .leftJoin(card, eq(card.id, transfer.toCardId))
      .where(
        and(
          eq(transfer.userId, userId),
          or(isOrigin(source.ref), isDestination(source.ref)),
          or(
            near(transfer.sentAt),
            near(transfer.receivedAt),
            and(
              gte(transfer.paidDueOn, shiftDay(days.first, -TRANSFER_WINDOW_DAYS)),
              sql`${transfer.paidDueOn} <= ${shiftDay(days.last, TRANSFER_WINDOW_DAYS)}`,
            ),
            sql`exists (
            select 1 from json_each(${transfer.bankLines}) as line
            where line.value ->> 'day' >= ${days.first} and line.value ->> 'day' <= ${days.last}
          )`,
            sql`exists (
            select 1 from json_each(${transfer.convertedFrom}, '$.movements') as movement
            where movement.value ->> 'occurredAt' >= ${start.getTime()} and movement.value ->> 'occurredAt' < ${end.getTime()}
          )`,
          ),
        ),
      )
  );
}

export function toTransferLegs(
  source: ResolvedSource,
  timeZone: string,
  rows: Awaited<ReturnType<typeof transferLegsQuery>>,
): { legs: SourceLeg[]; recorded: MovementFingerprint[] } {
  const recorded: MovementFingerprint[] = [];
  const legs = rows.map(({ transfer: row, leaves, linkedCents, from, to }): SourceLeg => {
    const type = leaves ? 'expense' : 'income';
    const lines = [
      ...parseBankLines(row.bankLines)
        .filter((line) => line.side === lineSide(type))
        .map((line) => ({ ...line, fromBank: true, occurredAt: startOfDayIn(timeZone, line.day) })),
      ...movementsOf(row.convertedFrom)
        .filter((movement) => (movement.productId ?? movement.cashWalletId ?? movement.cardId) === source.ref.id)
        .map((movement) => ({
          amountCents: movement.amountCents,
          occurredAt: new Date(movement.occurredAt),
          title: movement.statementTitle ?? movement.title,
          description: movement.description,
          hasBankId: movement.externalId !== null,
          fromBank: isFromBank(movement),
        })),
    ];
    for (const { amountCents, occurredAt, title, description, hasBankId } of lines)
      recorded.push({ type, amountCents, occurredAt, title: title || null, description, hasBankId });
    const fee = row.feeCents ?? 0;
    const paid = row.sentAmountCents + linkedCents - fee;
    const arrived = row.receivedAt ?? row.sentAt;
    const on = todayIn(timeZone, leaves ? row.sentAt : arrived);
    return {
      key: `leg:${row.id}:${lineSide(type)}`,
      type,
      amounts: leaves ? [paid, paid + fee] : [row.receivedAmountCents],
      // The bank writes a side some days around the other, and a late confirmation carries the day it was made.
      days: [on, todayIn(timeZone, row.sentAt), ...(row.paidDueOn ? [row.paidDueOn] : [])],
      taken: lines.some(({ fromBank }) => fromBank),
      other: leaves ? to : from,
      on,
      inTransit: !leaves && row.receivedAt === null,
      transfer: row,
      payment: null,
    };
  });
  // A card takes a payment in any currency, and its statement is in the card's.
  return {
    legs: legs.filter((leg) => leg.type === 'expense' || leg.transfer!.receivedCurrency === source.currency),
    recorded,
  };
}

/** The side of a card payment a source's statement has: what the card received, or what left the account. */
const paymentType = (source: ResolvedSource) => (source.ref.type === 'card' ? 'income' : 'expense');

/**
 * The movements that may be the other half of a card payment (#244): for a card's income, what left an
 * account or a wallet; for an account's expense, what arrived at a credit card. Only the same amount in
 * the card's own currency, so the transfer they make has no FX difference to work out.
 */
export function cardPaymentsQuery(
  db: Db,
  userId: string,
  source: ResolvedSource,
  timeZone: string,
  days: Days,
  rows: { type: 'income' | 'expense'; amountCents: number }[],
) {
  const type = paymentType(source);
  // A debit card has no debt to pay, and no amounts match nothing.
  const amounts =
    source.cardKind === 'debit'
      ? []
      : [...new Set(rows.filter((row) => row.type === type).map((row) => row.amountCents))];
  const { start, end } = windowOf(timeZone, days);
  return db
    .select({ movement: transaction, name: sql<string>`coalesce(${card.name}, ${cashWallet.name}, ${product.name})` })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cashWallet, eq(cashWallet.id, transaction.cashWalletId))
    .leftJoin(product, eq(product.id, sql`coalesce(${transaction.productId}, ${card.productId})`))
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, type === 'income' ? 'expense' : 'income'),
        type === 'income' ? isNull(transaction.cardId) : and(isNotNull(card.id), eq(card.kind, 'credit')),
        type === 'income' ? undefined : eq(product.currency, source.currency),
        eq(transaction.currency, source.currency),
        isNull(transaction.transferId),
        isNull(transaction.recurringExpenseId),
        isNull(transaction.installmentMonths),
        // The user already said it is not a payment.
        eq(transaction.refund, false),
        gte(transaction.occurredAt, start),
        lt(transaction.occurredAt, end),
        sql`${transaction.amountCents} in (select value from json_each(${JSON.stringify(amounts)}))`,
      ),
    );
}

export const toCardPayments = (
  source: ResolvedSource,
  timeZone: string,
  movements: Awaited<ReturnType<typeof cardPaymentsQuery>>,
) =>
  movements.map(({ movement, name }): SourceLeg => {
    const on = todayIn(timeZone, movement.occurredAt);
    return {
      key: `payment:${movement.id}`,
      type: paymentType(source),
      amounts: [movement.amountCents],
      days: [on],
      taken: false,
      other: name,
      on,
      inTransit: false,
      transfer: null,
      payment: movement,
    };
  });

/** One transfer a row may be, as the preview shows it. */
export type TransferMatchView = {
  /** What a row's `transfer` takes to pick this one. */
  key: string;
  /** `recorded`: a transfer already there. `payment`: the other movement of a card payment, which becomes one with this row. */
  kind: 'recorded' | 'payment';
  transferId: string | null;
  /** The source on its other side. */
  other: string;
  /** The day it was recorded. */
  on: string;
  amount: number;
  /** Still in transit: this row receives it. */
  inTransit: boolean;
  suggested: boolean;
};

export const toTransferMatchView = ({ leg, suggested }: TransferCandidate<SourceLeg>): TransferMatchView => ({
  key: leg.key,
  kind: leg.transfer ? 'recorded' : 'payment',
  transferId: leg.transfer?.id ?? null,
  other: leg.other,
  on: leg.on,
  amount: fromCents(leg.amounts[0]!),
  inTransit: leg.inTransit,
  suggested,
});

/** What the user picked for each row, refused when it is no longer possible or two rows are the same one. */
export function planTransfers(chosen: (string | undefined)[], candidates: TransferCandidate<SourceLeg>[][]) {
  const used = new Set<string>();
  return chosen.map((key, index) => {
    if (!key) return undefined;
    const pick = candidates[index]!.find(({ leg }) => leg.key === key);
    if (!pick) throw new AppError('transfer_match_changed', 409);
    if (used.has(key)) throw new AppError('transfer_match_twice');
    used.add(key);
    return pick.leg;
  });
}

/**
 * A statement that fails its whole batch with `transfer_match_changed` when a picked transfer or movement
 * is not as the user saw it: edited, deleted, or joined by another line. It goes before the writes, and
 * works as `openSourcesGuard` does (accounts/open-guard.ts).
 */
export function unchangedGuard(db: Db, userId: string, legs: SourceLeg[]) {
  const transfers = legs.flatMap(({ transfer: row, type }) =>
    row
      ? [
          {
            id: row.id,
            side: lineSide(type),
            source:
              type === 'expense'
                ? (row.fromProductId ?? row.fromCashWalletId)
                : (row.toProductId ?? row.toCashWalletId ?? row.toCardId),
            sent: row.sentAmountCents,
            received: row.receivedAmountCents,
            arrivedAt: row.receivedAt?.getTime() ?? null,
          },
        ]
      : [],
  );
  const payments = legs.flatMap(({ payment }) =>
    payment
      ? [
          {
            id: payment.id,
            source: payment.productId ?? payment.cashWalletId ?? payment.cardId,
            amount: payment.amountCents,
            at: payment.occurredAt.getTime(),
          },
        ]
      : [],
  );
  const verdict = sql`json_extract('{}', case when ${legs.length} = (
    select count(*) from json_each(${JSON.stringify(transfers)}) as pick
    join ${transfer} on ${transfer.id} = pick.value ->> 'id' and ${transfer.userId} = ${userId}
    where ${transfer.sentAmountCents} = pick.value ->> 'sent'
      and ${transfer.receivedAmountCents} = pick.value ->> 'received'
      and ${transfer.receivedAt} is pick.value ->> 'arrivedAt'
      and pick.value ->> 'source' = case pick.value ->> 'side'
        when 'from' then coalesce(${transfer.fromProductId}, ${transfer.fromCashWalletId})
        else coalesce(${transfer.toProductId}, ${transfer.toCashWalletId}, ${transfer.toCardId}) end
      and not ${sideTaken(sql`pick.value ->> 'side'`)}
  ) + (
    select count(*) from json_each(${JSON.stringify(payments)}) as pick
    join ${transaction} on ${transaction.id} = pick.value ->> 'id' and ${transaction.userId} = ${userId}
    where ${transaction.amountCents} = pick.value ->> 'amount'
      and ${transaction.occurredAt} = pick.value ->> 'at'
      and ${transaction.transferId} is null and ${transaction.recurringExpenseId} is null
      and pick.value ->> 'source' = coalesce(${transaction.productId}, ${transaction.cashWalletId}, ${transaction.cardId})
  ) then '$' else 'transfer_match_changed' end)`;
  // In the `where`: Drizzle drops the table names of a selected expression, and these joins need them.
  return db
    .select({ checked: sql`1` })
    .from(sql`(select 1)`)
    .where(verdict);
}

/** Puts the bank's line in the side it is. The transfer keeps its amounts and its dates (D7). */
export const joinLine = (
  db: Db,
  userId: string,
  transferId: string,
  line: BankLine,
  externalId: string | null,
  timeZone: string,
) =>
  db
    .update(transfer)
    .set(
      joinedFields(line, externalId, {
        start: startOfDayIn(timeZone, line.day),
        end: startOfDayIn(timeZone, shiftDay(line.day, 1)),
      }),
    )
    .where(and(eq(transfer.id, transferId), eq(transfer.userId, userId)));
