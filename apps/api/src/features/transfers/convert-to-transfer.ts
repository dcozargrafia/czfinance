import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import { openSourcesGuardSql } from '../accounts/open-guard';
import { resolveSource, sourceRef, type ResolvedSource, type SourceRef } from '../accounts/source';
import { transaction } from '../transactions/transaction.schema';
import { serialiseConvertedFrom } from './converted-movements';
import { transferRows, type CreateTransferInput } from './create-transfer';
import { transfer } from './transfer.schema';

export const convertToTransferInput = z
  .object({
    transactionId: z.string().min(1).describe('The registered movement that becomes one side of the transfer'),
    counterpartTransactionId: z
      .string()
      .min(1)
      .optional()
      .describe('Merge two movements: the expense and the income that are the other half of each other'),
    otherSide: sourceRef
      .optional()
      .describe('The other side of the transfer: a product, cash wallet or credit card. Required when merging nothing'),
  })
  .refine((input) => Boolean(input.counterpartTransactionId) !== Boolean(input.otherSide), {
    message: 'Give either counterpartTransactionId or otherSide, not both',
  });

export type ConvertToTransferInput = z.infer<typeof convertToTransferInput>;

type Movement = typeof transaction.$inferSelect;

/** One statement as D1 binds it: a conversion adds several of them to the single batch that writes it. */
export type ConversionStatement = { sql: string; params: unknown[] };

/** One of the user's own movements, whatever state it is in; convertibility is a separate question. */
async function movementOf(db: Db, userId: string, id: string): Promise<Movement> {
  const row = await db
    .select()
    .from(transaction)
    .where(and(eq(transaction.id, id), eq(transaction.userId, userId)))
    .get();
  return found(row, 'transaction_not_found');
}

/**
 * The four movements a transfer cannot absorb (S6). Each reason gets its own code so the user is told
 * which one it is instead of a generic refusal.
 *
 * A movement linked to a recurring expense is blocked while that definition runs, because converting it
 * on its own would leave the definition still counting on it (S10). Converting the whole definition
 * passes its id as `lifted`: that is the conversion which rewrites the link, and it is the only one.
 */
function assertConvertible(movement: Movement, lifted?: string) {
  // A fee or an FX difference already hangs off a transfer: it is part of that transfer, not a movement.
  if (movement.transferId) throw new AppError('transaction_from_transfer', 409);
  if (movement.installmentMonths) throw new AppError('transaction_installment_not_convertible', 409);
  if (movement.recurringExpenseId && movement.recurringExpenseId !== lifted)
    throw new AppError('transaction_recurring_not_convertible', 409);
  // A card charge is debt taken on, not money leaving an account, so it has no other side to send to.
  if (movement.cardId) throw new AppError('transaction_card_charge_not_convertible', 409);
}

/** Where the money sat: a product or a cash wallet (a card charge is already refused). */
function movementSource(movement: Movement): { type: 'product' | 'cash_wallet'; id: string } {
  if (movement.productId) return { type: 'product', id: movement.productId };
  if (movement.cashWalletId) return { type: 'cash_wallet', id: movement.cashWalletId };
  throw new AppError('transaction_card_charge_not_convertible', 409);
}

/** A transfer carries a short label; the movement's own title becomes it, and undo restores the rest. */
function noteFrom(movement: Movement): string | undefined {
  const title = movement.title?.trim();
  return title ? title.slice(0, 200) : undefined;
}

/**
 * The insert, written as raw SQL only because it carries its own guard: the transfer lands only while
 * every movement it replaces still exists and belongs to no transfer. Two racing conversions of the same
 * movement therefore write exactly one transfer, and the loser writes nothing (the same reason and shape
 * as bank-sync/accept-pair.ts).
 */
function guardedTransferInsert(values: typeof transfer.$inferInsert, movementIds: string[], userId: string) {
  const stillFree = `exists (select 1 from "transaction" where id = ? and user_id = ? and transfer_id is null)`;
  return {
    sql: `insert into transfer (
      id, user_id, from_product_id, from_cash_wallet_id, to_product_id, to_cash_wallet_id, to_card_id,
      sent_amount_cents, sent_currency, received_amount_cents, received_currency, fee_cents, cost_basis_cents,
      note, converted_from, sent_at, received_at
    )
    select ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    where ${movementIds.map(() => stillFree).join(' and ')}`,
    params: [
      values.id,
      userId,
      values.fromProductId ?? null,
      values.fromCashWalletId ?? null,
      values.toProductId ?? null,
      values.toCashWalletId ?? null,
      values.toCardId ?? null,
      values.sentAmountCents,
      values.sentCurrency,
      values.receivedAmountCents,
      values.receivedCurrency,
      values.feeCents ?? null,
      values.costBasisCents ?? null,
      values.note ?? null,
      values.convertedFrom ?? null,
      values.sentAt.getTime(),
      values.receivedAt ? values.receivedAt.getTime() : null,
      ...movementIds.flatMap((id) => [id, userId]),
    ],
  };
}

/**
 * The statements one conversion writes, in the order the batch needs them: the guarded transfer
 * insert, the entries it links (a conversion has none) and the removal of the movements it absorbed.
 *
 * A conversion has no fee and no FX difference, so `linked` is always empty; the branch stays for
 * `transferRows`' contract.
 */
function conversionStatements(
  db: Db,
  userId: string,
  values: typeof transfer.$inferInsert,
  movements: Movement[],
  linked: (typeof transaction.$inferInsert)[],
): ConversionStatement[] {
  const movementIds = movements.map((movement) => movement.id);
  const remove = db
    .delete(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        inArray(transaction.id, movementIds),
        // The movements go only once their transfer exists, so a refused insert removes nothing.
        sql`exists (select 1 from transfer where id = ${values.id} and user_id = ${userId})`,
      ),
    )
    .toSQL();
  return [
    guardedTransferInsert(values, movementIds, userId),
    ...(linked.length ? [db.insert(transaction).values(linked).toSQL()] : []),
    remove,
  ];
}

/**
 * One movement turned into the transfer it should have been (S1c): the side the money left, the side it
 * arrived at, the same amount on the movement's own day.
 *
 * Exported because converting a whole recurring expense rewrites each of its past movements in ONE batch
 * through this same function, never through a second way of turning a movement into a transfer.
 */
export async function planMovementConversion(
  db: Db,
  userId: string,
  movement: Movement,
  other: ResolvedSource,
  lifted?: string,
): Promise<{ transferId: string; statements: ConversionStatement[] }> {
  assertConvertible(movement, lifted);
  let from: { type: 'product' | 'cash_wallet'; id: string };
  let to: SourceRef;
  let outgoing: Movement | null;
  if (movement.type === 'expense') {
    // An expense left an account, so the user's picked side is where the money arrived.
    outgoing = movement;
    from = movementSource(movement);
    to = other.ref;
  } else {
    // An income arrived at one, so the picked side is where it came from; a card is never an origin.
    if (other.ref.type === 'card') throw new AppError('transfer_conversion_card_origin', 400);
    outgoing = null;
    from =
      other.ref.type === 'product' ? { type: 'product', id: other.ref.id } : { type: 'cash_wallet', id: other.ref.id };
    to = movementSource(movement);
  }
  // v1 converts only a transfer where the same amount leaves and arrives (S4).
  if (other.currency !== movement.currency) throw new AppError('transfer_conversion_currency_mismatch');

  const id = crypto.randomUUID();
  const sentAt = (outgoing ?? movement).occurredAt;
  const transferInput: CreateTransferInput = {
    from,
    to,
    amount: fromCents(movement.amountCents),
    sentAt: sentAt.toISOString(),
    note: noteFrom(outgoing ?? movement),
  };
  const { values, linked } = await transferRows(db, userId, id, transferInput);
  values.convertedFrom = JSON.stringify(serialiseConvertedFrom([movement]));
  return { transferId: id, statements: conversionStatements(db, userId, values, [movement], linked) };
}
/**
 * Turns movements the user already registered into ONE transfer between their own sources (S1c, S1d):
 * either one movement plus the source on the other side, or the two movements that are each other's
 * half. The movements are deleted in the same batch, so the ledger never counts a transfer as income or
 * expense (D3), and their exact rows are kept on the transfer for "Undo" (S5).
 *
 * Only a same-amount, same-currency transfer is converted (S4).
 */
export async function convertToTransfer(
  db: Db,
  userId: string,
  input: ConvertToTransferInput,
): Promise<{ transferId: string }> {
  const first = await movementOf(db, userId, input.transactionId);
  const second = input.counterpartTransactionId ? await movementOf(db, userId, input.counterpartTransactionId) : null;
  if (second) assertConvertible(second);
  assertConvertible(first);

  let transferId: string;
  let statements: ConversionStatement[];
  if (second) {
    if (first.type === second.type) throw new AppError('transfer_conversion_types_mismatch');
    if (first.amountCents !== second.amountCents) throw new AppError('transfer_conversion_amount_mismatch');
    if (first.currency !== second.currency) throw new AppError('transfer_conversion_currency_mismatch');
    const outgoing = first.type === 'expense' ? first : second;
    const incoming = first.type === 'expense' ? second : first;
    transferId = crypto.randomUUID();
    const { values, linked } = await transferRows(db, userId, transferId, {
      from: movementSource(outgoing),
      to: movementSource(incoming),
      amount: fromCents(first.amountCents),
      sentAt: outgoing.occurredAt.toISOString(),
      note: noteFrom(outgoing),
    });
    values.convertedFrom = JSON.stringify(serialiseConvertedFrom([first, second]));
    statements = conversionStatements(db, userId, values, [first, second], linked);
  } else {
    const planned = await planMovementConversion(db, userId, first, await resolveSource(db, userId, input.otherSide!));
    transferId = planned.transferId;
    statements = planned.statements;
  }

  const guard = openSourcesGuardSql(db, userId, {
    sources: input.otherSide && [input.otherSide],
    transactionIds: [first.id, ...(second ? [second.id] : [])],
  });
  const [, inserted] = await db.$client.batch(
    [guard, ...statements].map(({ sql: text, params }) => db.$client.prepare(text).bind(...params)),
  );
  // Nothing was inserted: another request converted or deleted the movement first, so none is left to convert.
  if (!inserted?.meta.changes) throw new AppError('transaction_not_found', 404);
  return { transferId };
}
