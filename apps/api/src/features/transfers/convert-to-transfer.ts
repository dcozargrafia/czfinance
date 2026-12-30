import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import { openSourcesGuardSql } from '../accounts/open-guard';
import { resolveSource, sourceRef, sourceRefOf, type ResolvedSource } from '../accounts/source';
import { transaction } from '../transactions/transaction.schema';
import { serialiseConvertedFrom } from './converted-movements';
import { transferRows, type CreateTransferInput } from './create-transfer';
import { settleRecurringTransfer, type SettledRecurring } from './settle-recurring-transfer';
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
  // A purchase on a card is debt taken on, not money leaving an account, so it has no other side to send to.
  // An income on one may be its payment, and only the user can tell it from a refund (#244).
  if (movement.cardId && movement.type === 'expense')
    throw new AppError('transaction_card_charge_not_convertible', 409);
}

/** Where the money left: a product or a cash wallet (a card charge is already refused). */
function originOf(movement: Movement): { type: 'product' | 'cash_wallet'; id: string } {
  if (movement.productId) return { type: 'product', id: movement.productId };
  if (movement.cashWalletId) return { type: 'cash_wallet', id: movement.cashWalletId };
  throw new AppError('transaction_card_charge_not_convertible', 409);
}

/**
 * Where the money arrived, which may be a card. Its debt can be in several currencies (D6), so the
 * movement's own says which one was paid.
 */
function destinationOf(movement: Movement): Pick<CreateTransferInput, 'to' | 'debtCurrency'> {
  return { to: sourceRefOf(movement), debtCurrency: movement.cardId ? movement.currency : undefined };
}

/** When the money of two merged movements arrived: on the income's own day, never before it left. */
export const arrivalOf = (paid: Movement, received: Movement) =>
  received.occurredAt > paid.occurredAt ? received.occurredAt : paid.occurredAt;

/** A transfer carries a short label; the movement's own title becomes it, and undo restores the rest. */
export function noteFrom(movement: Movement): string | undefined {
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
 * A conversion has no fee, and `linked` is the FX difference of a card payment in a foreign currency (D7).
 * It hangs from the transfer, so when the insert was refused its foreign key fails the whole batch.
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
): Promise<{ transferId: string; values: typeof transfer.$inferInsert; statements: ConversionStatement[] }> {
  assertConvertible(movement, lifted);
  let sides: Pick<CreateTransferInput, 'from' | 'to' | 'debtCurrency'>;
  if (movement.type === 'expense') {
    // An expense left an account, so the user's picked side is where the money arrived.
    sides = { from: originOf(movement), to: other.ref };
  } else {
    // An income arrived at one, so the picked side is where it came from; a card is never an origin.
    if (other.ref.type === 'card') throw new AppError('transfer_conversion_card_origin', 400);
    sides = { from: { type: other.ref.type, id: other.ref.id }, ...destinationOf(movement) };
  }
  // v1 converts only a transfer where the same amount leaves and arrives (S4).
  if (other.currency !== movement.currency) throw new AppError('transfer_conversion_currency_mismatch');

  const id = crypto.randomUUID();
  const transferInput: CreateTransferInput = {
    ...sides,
    amount: fromCents(movement.amountCents),
    sentAt: movement.occurredAt.toISOString(),
    note: noteFrom(movement),
  };
  const { values, linked } = await transferRows(db, userId, id, transferInput, {
    excludeTransactionIds: [movement.id],
  });
  values.convertedFrom = JSON.stringify(serialiseConvertedFrom([movement]));
  return { transferId: id, values, statements: conversionStatements(db, userId, values, [movement], linked) };
}

/**
 * Turns movements the user already registered into ONE transfer between their own sources (S1c, S1d):
 * either one movement plus the source on the other side, or the two movements that are each other's
 * half. The movements are deleted in the same batch, so the ledger never counts a transfer as income or
 * expense (D3), and their exact rows are kept on the transfer for "Undo" (S5).
 *
 * Only a same-amount, same-currency transfer is converted (S4), except the two movements of a card payment
 * in a foreign currency: together they say what was paid and what debt it settled (D7).
 */
export async function convertToTransfer(
  db: Db,
  userId: string,
  input: ConvertToTransferInput,
): Promise<{ transferId: string; settledRecurring: SettledRecurring | null }> {
  const first = await movementOf(db, userId, input.transactionId);
  const second = input.counterpartTransactionId ? await movementOf(db, userId, input.counterpartTransactionId) : null;
  if (second) assertConvertible(second);
  assertConvertible(first);

  let transferId: string;
  let values: typeof transfer.$inferInsert;
  let statements: ConversionStatement[];
  if (second) {
    if (first.type === second.type) throw new AppError('transfer_conversion_types_mismatch');
    const outgoing = first.type === 'expense' ? first : second;
    const incoming = first.type === 'expense' ? second : first;
    const sameCurrency = outgoing.currency === incoming.currency;
    if (sameCurrency && outgoing.amountCents !== incoming.amountCents)
      throw new AppError('transfer_conversion_amount_mismatch');
    if (!sameCurrency && !incoming.cardId) throw new AppError('transfer_conversion_currency_mismatch');
    transferId = crypto.randomUUID();
    const rows = await transferRows(
      db,
      userId,
      transferId,
      {
        from: originOf(outgoing),
        ...destinationOf(incoming),
        amount: fromCents(outgoing.amountCents),
        receivedAmount: fromCents(incoming.amountCents),
        sentAt: outgoing.occurredAt.toISOString(),
        note: noteFrom(outgoing),
      },
      { excludeTransactionIds: [first.id, second.id], receivedAt: arrivalOf(outgoing, incoming) },
    );
    values = rows.values;
    values.convertedFrom = JSON.stringify(serialiseConvertedFrom([first, second]));
    statements = conversionStatements(db, userId, values, [first, second], rows.linked);
  } else {
    const planned = await planMovementConversion(db, userId, first, await resolveSource(db, userId, input.otherSide!));
    ({ transferId, values, statements } = planned);
  }

  const guard = openSourcesGuardSql(db, userId, {
    sources: input.otherSide && [input.otherSide],
    transactionIds: [first.id, ...(second ? [second.id] : [])],
  });
  const [, inserted] = await db.$client
    .batch([guard, ...statements].map(({ sql: text, params }) => db.$client.prepare(text).bind(...params)))
    .catch((error: unknown) => {
      if (/FOREIGN KEY constraint failed/.test(String(error))) throw new AppError('transaction_not_found', 404);
      throw error;
    });
  // Nothing was inserted: another request converted or deleted the movement first, so none is left to convert.
  if (!inserted?.meta.changes) throw new AppError('transaction_not_found', 404);
  return { transferId, settledRecurring: await settleRecurringTransfer(db, userId, values) };
}
