import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { startOfDayIn } from '../../shared/day-range';
import { AppError, found } from '../../shared/errors';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { resolveSource, sourceRef, type SourceRef } from '../accounts/source';
import { openSourcesGuardSql } from '../accounts/open-guard';
import { recognizeRecurringTransfer } from '../recurring-transfers/recognize-recurring-transfer';
import { requireSettings } from '../settings/get-settings';
import { inboxLine } from '../transfers/bank-lines';
import { transferRows, type CreateTransferInput } from '../transfers/create-transfer';
import { transfer } from '../transfers/transfer.schema';
import { transaction } from '../transactions/transaction.schema';
import { bankSyncRow } from './bank-sync-row.schema';
import { pendingRow, alreadyRecorded, type PendingRow } from './pending-row';

export const acceptTransferInput = z
  .object({
    rowId: z.string().min(1).describe('The row waiting in the inbox that becomes one side of the transfer'),
    otherSide: sourceRef.describe('The other side: a product, cash wallet, or the credit card it paid'),
  })
  .describe('One waiting movement and the account on its other side');

export type AcceptTransferInput = z.infer<typeof acceptTransferInput>;

/** The row's own account holds one side, so its link must be mapped to a product. */
function productSide(row: PendingRow): { type: 'product'; id: string } {
  if (!row.productId) throw new AppError('bank_sync_row_unmapped');
  return { type: 'product', id: row.productId };
}

/** The other side as the transfer stores it: only a product or a cash wallet can start one. */
const originSide = (ref: SourceRef): { type: 'product' | 'cash_wallet'; id: string } =>
  ref.type === 'product' ? { type: 'product', id: ref.id } : { type: 'cash_wallet', id: ref.id };

/** The transfer's own columns, in the order the guarded insert below binds them. */
const TRANSFER_COLUMNS = [
  'id',
  'user_id',
  'from_product_id',
  'from_cash_wallet_id',
  'to_product_id',
  'to_cash_wallet_id',
  'to_card_id',
  'sent_amount_cents',
  'sent_currency',
  'received_amount_cents',
  'received_currency',
  'fee_cents',
  'cost_basis_cents',
  'note',
  'bank_charge_ids',
  'bank_lines',
  'sent_at',
  'received_at',
];

/** One bind per column of the insert, written from the list so the two can never drift apart. */
const PLACEHOLDERS = TRANSFER_COLUMNS.map(() => '?').join(', ');

/**
 * The transfer, written only while its row still waits in the inbox.
 *
 * As in `accept-pair.ts`, the guard IS the statement: two requests that both read the row as
 * pending would each insert their own transfer, and only the accept mark is deduplicated. The
 * request that loses the race inserts nothing, then marks nothing, and answers not found.
 */
function rowTransferInsert(values: typeof transfer.$inferInsert, rowId: string, userId: string) {
  const pending = `exists (select 1 from bank_sync_row where id = ? and user_id = ? and status = 'pending')`;
  return {
    sql: `insert into transfer (${TRANSFER_COLUMNS.join(', ')})
    select ${PLACEHOLDERS}
    where ${pending}`,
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
      values.bankChargeIds ?? null,
      values.bankLines ?? null,
      values.sentAt.getTime(),
      values.receivedAt ? values.receivedAt.getTime() : null,
      rowId,
      userId,
    ],
  };
}

/**
 * Books one waiting inbox row as ONE side of a transfer, with the account on its other side picked
 * by hand (S1a). The row's own account is the side the bank saw, and its type says which way the
 * money went: an expense is money leaving, so the picked side is where it arrived; an income is
 * money arriving, so the picked side is where it came from, and a card is never an origin.
 *
 * Only a same-amount, same-currency transfer is booked (S4, S9). The row is marked accepted in the
 * same batch that writes the transfer, so a refused insert leaves it waiting and untouched (D3).
 * A row the user already recorded is never converted: its movement would stay in the ledger and the
 * transfer would count the same money twice (D3, S8).
 */
export async function acceptTransfer(
  db: Db,
  userId: string,
  locale: Locale,
  input: AcceptTransferInput,
): Promise<{ transferId: string }> {
  const row = found(await pendingRow(db, userId, input.rowId), 'bank_sync_row_not_found');
  const own = productSide(row);
  // The product's currency can change while the row waits; booking then would use the wrong money.
  if (row.productCurrency !== row.currency) throw new AppError('bank_product_currency_mismatch');
  if (await alreadyRecorded(db, userId, locale, row)) throw new AppError('bank_sync_row_duplicate', 409);
  const other = await resolveSource(db, userId, input.otherSide);
  if (other.currency !== row.currency) throw new AppError('transfer_conversion_currency_mismatch');
  const leaving = row.type === 'expense';
  // A card charge is debt taken on, never money leaving an account, so a transfer cannot start at one.
  if (!leaving && other.ref.type === 'card') throw new AppError('transfer_conversion_card_origin', 400);

  const transferInput: CreateTransferInput = {
    from: leaving ? own : originSide(other.ref),
    to: leaving ? other.ref : own,
    amount: fromCents(row.amountCents),
    // The day the bank booked it, in the user's timezone.
    sentAt: startOfDayIn((await requireSettings(db, userId)).timezone, row.bookedOn).toISOString(),
  };
  const id = crypto.randomUUID();
  const { values, linked } = await transferRows(db, userId, id, transferInput);
  values.bankChargeIds = JSON.stringify([row.externalId]);
  values.bankLines = JSON.stringify([inboxLine(row, true)]);
  const claim = db
    .update(bankSyncRow)
    .set({ status: 'accepted', transferId: id })
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending'), eq(bankSyncRow.id, row.id)))
    .toSQL();
  // D1's own batch: every statement or none, in order, with the guarded insert first while the row
  // still waits. A same-currency transfer carries no fee and no FX difference, so `linked` is empty;
  // the branch stays for the row contract `transferRows` keeps for every caller.
  const statements = [
    openSourcesGuardSql(db, userId, { sources: [transferInput.from, transferInput.to] }),
    rowTransferInsert(values, row.id, userId),
    ...(linked.length ? [db.insert(transaction).values(linked).toSQL()] : []),
    claim,
  ];
  const [, inserted] = await db.$client.batch(
    statements.map(({ sql, params }) => db.$client.prepare(sql).bind(...params)),
  );
  // Nothing was inserted: another request booked the row first, so nothing is left to accept.
  if (!inserted?.meta.changes) throw new AppError('bank_sync_row_not_found');
  /**
   * The row may be the leg a recurring transfer was waiting for (S2). The sides are the ones this
   * transfer was written with, and the day the bank booked it is the day the money moved.
   */
  const side = (ref: SourceRef) => ({
    productId: ref.type === 'product' ? ref.id : null,
    cashWalletId: ref.type === 'cash_wallet' ? ref.id : null,
  });
  const origin = side(transferInput.from);
  const destination = side(transferInput.to);
  await recognizeRecurringTransfer(db, userId, id, {
    fromProductId: origin.productId,
    fromCashWalletId: origin.cashWalletId,
    toProductId: destination.productId,
    toCashWalletId: destination.cashWalletId,
    amountCents: row.amountCents,
    currency: row.currency,
    bookedOn: row.bookedOn,
  });
  return { transferId: id };
}
