import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found, type ErrorCode } from '../../shared/errors';
import { log } from '../../shared/log';
import { assertSourceOpen, openSourcesGuard, openSourcesGuardSql } from '../accounts/open-guard';
import { resolveSource, sourceColumns, sourceKey, sourceRefOf, type ResolvedSource } from '../accounts/source';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { transaction } from '../transactions/transaction.schema';
import { planMovementConversion, type ConversionStatement } from '../transfers/convert-to-transfer';
import { recurringTransferSide } from './create-recurring-transfer';
import { recurringTransfer } from './recurring-transfer.schema';

export const convertRecurringExpenseInput = z.object({
  id: z.string().min(1).describe('The recurring expense that becomes a recurring transfer'),
  to: recurringTransferSide.describe("Destination: one of the user's own products or cash wallets, never a card"),
  history: z
    .enum(['keep', 'convert'])
    .describe(
      "What the movements already confirmed become: 'keep' leaves them as expenses and only unlinks them; 'convert' rewrites each one into the transfer it should have been",
    ),
  preview: z
    .boolean()
    .optional()
    .describe(
      'Answer how many movements converting the history would rewrite, and their total, without writing anything',
    ),
});

export type ConvertRecurringExpenseInput = z.infer<typeof convertRecurringExpenseInput>;

/** What the preview answers: the movements converting the history would rewrite, and their total. */
export type ConversionPreview = { movements: number; totalCents: number; currency: string };

export type ConvertRecurringExpenseResult =
  { preview: ConversionPreview } | { recurringTransferId: string; convertedMovements: number };

/**
 * The most past movements one conversion rewrites, all in its single batch.
 *
 * Each movement costs two statements inside that batch — the transfer and the removal of its movement —
 * which D1 charges as one query, but it also costs two reads outside it, because the transfer writer
 * resolves both of its sides. D1 allows 50 queries per Worker invocation, and this request already
 * spends about six (the session, the expense, the destination, the movements, the batch), so eighteen
 * movements keep it near 42. Splitting a longer history into several batches would leave it half
 * converted when one fails, so it is refused instead.
 */
const MAX_HISTORY_MOVEMENTS = 18;

type Movement = typeof transaction.$inferSelect;

/** The movements the expense already confirmed, newest last, owned by the caller. */
const linkedMovements = (db: Db, userId: string, recurringExpenseId: string) =>
  db
    .select()
    .from(transaction)
    .where(and(eq(transaction.recurringExpenseId, recurringExpenseId), eq(transaction.userId, userId)));

/**
 * Every movement planned through the same path a hand conversion takes, or one refusal for all of them:
 * the caller writes nothing when any movement cannot become a transfer, so the history is never half
 * converted. The refusal keeps the first movement's own code and lists every one that failed.
 *
 * `recurringExpenseId` is the definition being replaced: its own link is the one this conversion lifts.
 */
async function planHistory(
  db: Db,
  userId: string,
  movements: Movement[],
  destination: ResolvedSource,
  recurringExpenseId: string,
) {
  const plans: { transferId: string; statements: ConversionStatement[] }[] = [];
  const refused: { id: string; code: ErrorCode; status: number }[] = [];
  for (const movement of movements) {
    try {
      plans.push(await planMovementConversion(db, userId, movement, destination, recurringExpenseId));
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      refused.push({ id: movement.id, code: error.code, status: error.status });
    }
  }
  const [first] = refused;
  if (first) {
    throw new AppError(first.code, first.status, {
      total: movements.length,
      refused: refused.map(({ id, code }) => ({ id, code })),
    });
  }
  return plans;
}

/**
 * The batch's own guard: the recurring transfer lands only while the expense still has exactly the free
 * movements the history was planned from, and the whole batch goes with it otherwise.
 *
 * SQLite has no way to raise from a plain statement (RAISE exists only inside triggers, and this fork
 * ships none), so the guard is a row the table refuses: when the count no longer matches, both origin
 * columns bind null, the insert violates `recurring_transfer_one_origin`, and D1 rolls the whole batch
 * back. A movement converted, deleted or confirmed elsewhere between the planning read and this batch
 * therefore costs the whole history, never half of it.
 */
function guardedRecurringInsert(
  values: typeof recurringTransfer.$inferInsert,
  userId: string,
  recurringExpenseId: string,
  movements: number,
) {
  const stillFree = `select count(*) = ? from "transaction" where user_id = ? and recurring_expense_id = ? and transfer_id is null`;
  return {
    sql: `with history (still_free) as (${stillFree})
    insert into recurring_transfer (
      id, user_id, name, amount_cents, currency, from_product_id, from_cash_wallet_id,
      to_product_id, to_cash_wallet_id, frequency, starts_on, next_due_on, notified_on, push_notified_on,
      skipped_on, converted_from_id
    )
    select ?, ?, ?, ?, ?,
      case when (select still_free from history) then ? else null end,
      case when (select still_free from history) then ? else null end,
      ?, ?, ?, ?, ?, ?, ?, ?, ?`,
    params: [
      movements,
      userId,
      recurringExpenseId,
      values.id,
      values.userId,
      values.name,
      values.amountCents,
      values.currency,
      values.fromProductId ?? null,
      values.fromCashWalletId ?? null,
      values.toProductId ?? null,
      values.toCashWalletId ?? null,
      values.frequency,
      values.startsOn,
      values.nextDueOn,
      values.notifiedOn ?? null,
      values.pushNotifiedOn ?? null,
      values.skippedOn ?? null,
      values.convertedFromId ?? null,
    ],
  };
}

/**
 * Turns a whole recurring expense into a recurring transfer that keeps its schedule (S7). The expense
 * stops, and `converted_from_id` keeps the audit trail.
 *
 * `history` decides what its past movements become: kept as expenses with their link cleared — which is
 * what makes them convertible by hand — or rewritten into the transfers they should have been, each one
 * through `convertToTransfer`'s own path and with its own `converted_from` record, so every one of them
 * can still be undone on its own.
 */
export async function convertRecurringExpense(
  db: Db,
  userId: string,
  input: ConvertRecurringExpenseInput,
): Promise<ConvertRecurringExpenseResult> {
  const item = found(
    await db
      .select()
      .from(recurringExpense)
      .where(and(eq(recurringExpense.id, input.id), eq(recurringExpense.userId, userId)))
      .get(),
    'recurring_not_found',
  );
  if (!item.active) throw new AppError('recurring_inactive', 409);
  // A card payment is debt taken on, not money moving between the user's own accounts (answer 3).
  if (item.cardId) throw new AppError('recurring_transfer_card_origin', 400);

  const from = sourceRefOf(item);
  const to = await resolveSource(db, userId, input.to);
  assertSourceOpen(to);
  if (sourceKey(from) === sourceKey(input.to)) throw new AppError('same_source');
  // One fixed amount in one currency, as in create_recurring_transfer: the confirmation writes a plain
  // transfer between the two sides, so the destination has to hold the expense's currency.
  if (to.currency !== item.currency) throw new AppError('invalid_input', 400);

  const origin = sourceColumns(from);
  const destination = sourceColumns(input.to);
  const recurringTransferId = crypto.randomUUID();
  const values: typeof recurringTransfer.$inferInsert = {
    id: recurringTransferId,
    userId,
    name: item.name,
    amountCents: item.amountCents,
    currency: item.currency,
    fromProductId: origin.productId,
    fromCashWalletId: origin.cashWalletId,
    toProductId: destination.productId,
    toCashWalletId: destination.cashWalletId,
    frequency: item.frequency,
    startsOn: item.startsOn,
    nextDueOn: item.nextDueOn,
    // The same due date is still being waited on: if the bill reminder already announced or pushed
    // it, the transfer must not announce it again under its own event.
    notifiedOn: item.notifiedOn,
    pushNotifiedOn: item.pushNotifiedOn,
    skippedOn: item.skippedOn,
    convertedFromId: item.id,
  };
  const stopExpense = db
    .update(recurringExpense)
    .set({ active: false })
    .where(and(eq(recurringExpense.id, item.id), eq(recurringExpense.userId, userId)));

  if (input.history === 'keep') {
    if (input.preview) return { preview: { movements: 0, totalCents: 0, currency: item.currency } };
    // One batch: the transfer, the expense stopping and its movements losing the link land together, so
    // a failure never leaves the expense converted halfway (D1 runs a batch as one transaction).
    await db.batch([
      openSourcesGuard(db, userId, { sources: [from, input.to] }),
      db.insert(recurringTransfer).values(values),
      stopExpense,
      db
        .update(transaction)
        .set({ recurringExpenseId: null })
        .where(and(eq(transaction.recurringExpenseId, item.id), eq(transaction.userId, userId))),
    ]);
    return { recurringTransferId, convertedMovements: 0 };
  }

  const movements = await linkedMovements(db, userId, item.id);
  if (movements.length > MAX_HISTORY_MOVEMENTS) {
    throw new AppError('recurring_conversion_history_too_long', 400, {
      movements: movements.length,
      limit: MAX_HISTORY_MOVEMENTS,
    });
  }
  // Planned before anything is written: a movement that cannot become a transfer refuses the whole
  // history here, while every read has written nothing.
  const plans = await planHistory(db, userId, movements, to, item.id);
  if (input.preview) {
    return {
      preview: {
        movements: movements.length,
        totalCents: movements.reduce((total, movement) => total + movement.amountCents, 0),
        currency: item.currency,
      },
    };
  }

  // The past movements may sit on an account closed since: rewriting them would move its money.
  const statements = [
    openSourcesGuardSql(db, userId, { sources: [from, input.to], transactionIds: movements.map(({ id }) => id) }),
    guardedRecurringInsert(values, userId, item.id, movements.length),
    stopExpense.toSQL(),
  ];
  for (const plan of plans) statements.push(...plan.statements);
  try {
    await db.$client.batch(statements.map(({ sql, params }) => db.$client.prepare(sql).bind(...params)));
  } catch (error) {
    // The guarded insert refused the history, so D1 rolled the whole batch back: nothing was converted.
    if (String(error).includes('recurring_transfer_one_origin')) {
      log.info('recurring_transfer_history_conversion_changed', {
        userId,
        recurringExpenseId: item.id,
        movements: movements.length,
      });
      throw new AppError('recurring_conversion_history_changed', 409);
    }
    throw error;
  }
  return { recurringTransferId, convertedMovements: plans.length };
}
