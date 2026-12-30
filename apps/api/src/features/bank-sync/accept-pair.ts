import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { startOfDayIn } from '../../shared/day-range';
import { AppError, found } from '../../shared/errors';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { openSourcesGuardSql } from '../accounts/open-guard';
import { recognizeRecurringTransfer } from '../recurring-transfers/recognize-recurring-transfer';
import { requireSettings } from '../settings/get-settings';
import { inboxLine } from '../transfers/bank-lines';
import { transferRows, type CreateTransferInput } from '../transfers/create-transfer';
import { transfer } from '../transfers/transfer.schema';
import { transaction } from '../transactions/transaction.schema';
import { bankSyncRow } from './bank-sync-row.schema';
import { pendingRow, alreadyRecorded } from './pending-row';
import { isPairShape, isSuggestedPair } from './suggest-pairs';

export const acceptPairInput = z
  .object({
    expenseRowId: z.string().min(1).describe('The row the money left on'),
    incomeRowId: z.string().min(1).describe('The row the same amount arrived on'),
    manual: z
      .boolean()
      .optional()
      .describe('The user paired two rows the suggestion missed: only the one-day window is not checked'),
  })
  .describe('The two halves of one transfer between the user’s own accounts');

export type AcceptPairInput = z.infer<typeof acceptPairInput>;

/**
 * The transfer, written only while both of its rows wait in the inbox.
 *
 * The guarded marks alone are not enough: two requests that both read the pair as pending each insert
 * their own transfer, and only the marks are deduplicated. The guard IS the statement here, so the
 * request that loses the race inserts nothing; it then marks nothing and answers not found.
 */
function pairTransfer(values: typeof transfer.$inferInsert, expenseRowId: string, incomeRowId: string, userId: string) {
  const pending = `exists (select 1 from bank_sync_row where id = ? and user_id = ? and status = 'pending')`;
  return {
    // A pair has no fee, no card and no FX difference, so only these columns are ever set.
    sql: `insert into transfer (
      id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, bank_charge_ids, bank_lines, sent_at, received_at
    )
    select ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    where ${pending} and ${pending}`,
    params: [
      values.id,
      userId,
      values.fromProductId,
      values.toProductId,
      values.sentAmountCents,
      values.sentCurrency,
      values.receivedAmountCents,
      values.receivedCurrency,
      values.bankChargeIds ?? null,
      values.bankLines ?? null,
      values.sentAt.getTime(),
      values.receivedAt ? values.receivedAt.getTime() : null,
      expenseRowId,
      userId,
      incomeRowId,
      userId,
    ],
  };
}

/**
 * Books the two halves of a transfer between the user's own accounts as ONE transfer (S6, D3),
 * never as an income and an expense: the money left one account and arrived at another, so nothing
 * was earned or spent. Both rows are marked accepted in the same batch that writes the transfer, so
 * a failure leaves neither booked nor accepted, and a second accept finds nothing pending. The
 * transfer is guarded by both rows still waiting, so two racing accepts write exactly one.
 *
 * Only the shape the inbox suggests is accepted by default: opposite types, the same amount and
 * currency, two different accounts, booked within a day of each other. A pair the user makes by
 * hand (`manual`) drops only that last window (S1b): every other rule still holds.
 *
 * A row the user already recorded on that account is never one of the halves: converting or
 * pairing it would leave the recorded movement in the ledger and add the same money again as a
 * transfer, which is what D3 and S8 forbid.
 */
export async function acceptPair(
  db: Db,
  userId: string,
  locale: Locale,
  input: AcceptPairInput,
): Promise<{ transferId: string }> {
  const expense = found(await pendingRow(db, userId, input.expenseRowId), 'bank_sync_row_not_found');
  const income = found(await pendingRow(db, userId, input.incomeRowId), 'bank_sync_row_not_found');
  const pairable = input.manual ? isPairShape(expense, income) : isSuggestedPair(expense, income);
  if (!pairable) throw new AppError('bank_pair_not_suggested');
  if (!expense.productId || !income.productId) throw new AppError('bank_sync_row_unmapped');
  // The product's currency can change while the row waits; booking then would use the wrong money.
  if (expense.productCurrency !== expense.currency || income.productCurrency !== income.currency)
    throw new AppError('bank_product_currency_mismatch');
  if (await alreadyRecorded(db, userId, locale, expense)) throw new AppError('bank_sync_row_duplicate', 409);
  if (await alreadyRecorded(db, userId, locale, income)) throw new AppError('bank_sync_row_duplicate', 409);

  const transferInput: CreateTransferInput = {
    from: { type: 'product', id: expense.productId },
    to: { type: 'product', id: income.productId },
    amount: fromCents(expense.amountCents),
    // The day the money left the origin account, in the user's timezone.
    sentAt: startOfDayIn((await requireSettings(db, userId)).timezone, expense.bookedOn).toISOString(),
  };
  const id = crypto.randomUUID();
  const { values, linked } = await transferRows(db, userId, id, transferInput);
  values.bankChargeIds = JSON.stringify([expense.externalId, income.externalId]);
  values.bankLines = JSON.stringify([inboxLine(expense, true), inboxLine(income, true)]);
  /**
   * Marks both halves in one statement, and only while both still wait: both are paired, or neither
   * is. Each row keeps the transfer it became, so a leg that arrives later can be absorbed (S3).
   */
  const claim = db
    .update(bankSyncRow)
    .set({
      status: 'accepted',
      transferId: id,
      pairRowId: sql`case ${bankSyncRow.id} when ${expense.id} then ${income.id} else ${expense.id} end`,
    })
    .where(
      and(
        eq(bankSyncRow.userId, userId),
        eq(bankSyncRow.status, 'pending'),
        sql`${bankSyncRow.id} in (${expense.id}, ${income.id})`,
        sql`2 = (select count(*) from ${bankSyncRow} where ${bankSyncRow.userId} = ${userId} and ${bankSyncRow.status} = 'pending' and ${bankSyncRow.id} in (${expense.id}, ${income.id}))`,
      ),
    )
    .toSQL();
  // D1's own batch: every statement or none, in order. The guarded insert runs first, while both
  // rows still wait, so the request that wins writes the transfer and the one that loses writes nothing.
  const statements = [
    openSourcesGuardSql(db, userId, { sources: [transferInput.from, transferInput.to] }),
    pairTransfer(values, expense.id, income.id, userId),
    // A pair never carries a fee or an FX difference, so this list is empty; it stays for transferRows' contract.
    ...(linked.length ? [db.insert(transaction).values(linked).toSQL()] : []),
    claim,
  ];
  const [, inserted] = await db.$client.batch(
    statements.map(({ sql, params }) => db.$client.prepare(sql).bind(...params)),
  );
  // Nothing was inserted: another request booked the pair first, so nothing is left to accept.
  if (!inserted?.meta.changes) throw new AppError('bank_sync_row_not_found');
  /**
   * The legs may be the ones a recurring transfer was waiting for (S2): the transfer is already
   * written, so the recognition only moves that row and stamps which due date it settled. A pair is
   * always product to product, and the day the money left is the day the bank booked it.
   */
  await recognizeRecurringTransfer(db, userId, id, {
    fromProductId: expense.productId,
    fromCashWalletId: null,
    toProductId: income.productId,
    toCashWalletId: null,
    amountCents: expense.amountCents,
    currency: expense.currency,
    bookedOn: expense.bookedOn,
  });
  return { transferId: id };
}
