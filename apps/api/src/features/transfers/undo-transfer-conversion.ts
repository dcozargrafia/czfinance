import { and, eq, getTableColumns, inArray, is, isNull, sql, SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { openSourcesGuard } from '../accounts/open-guard';
import { sourceRefOf } from '../accounts/source';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema';
import { category } from '../categories/category.schema';
import { systemCategoryId } from '../categories/system-categories';
import { expectedIncome } from '../expected-incomes/expected-income.schema';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { reopenTransferDueDate } from '../recurring-transfers/reopen-due-date';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { countedType } from '../transactions/counted-movement';
import { transaction } from '../transactions/transaction.schema';
import { isRecordedElsewhere } from './bank-charges';
import { parseConvertedFrom, restoredRows } from './converted-movements';
import { transfer } from './transfer.schema';

export const undoTransferConversionInput = z.object({ id: z.string().min(1) });

type RestoredRow = ReturnType<typeof restoredRows>[number];

/**
 * The row without the recurring definitions and expected incomes deleted since: the same `set null` the database applies to a
 * movement in the ledger, which it cannot apply to an id kept in JSON. Read inside the insert itself, so
 * a definition deleted at the same time never breaks it.
 */
const withLiveLinks = (row: RestoredRow, userId: string) => ({
  ...row,
  recurringExpenseId: sql`(select ${recurringExpense.id} from ${recurringExpense} where ${recurringExpense.id} = ${row.recurringExpenseId ?? null} and ${recurringExpense.userId} = ${userId})`,
  expectedIncomeId: sql`(select ${expectedIncome.id} from ${expectedIncome} where ${expectedIncome.id} = ${row.expectedIncomeId ?? null} and ${expectedIncome.userId} = ${userId})`,
  recurringTransferId: sql`(select ${recurringTransfer.id} from ${recurringTransfer} where ${recurringTransfer.id} = ${row.recurringTransferId ?? null} and ${recurringTransfer.userId} = ${userId})`,
});

/** Where a movement goes back to when its category was deleted: the same place an import books one without it. */
const FALLBACK_CATEGORY = { expense: 'other_expense', income: 'other_income' } as const;
type FallbackCategory = (typeof FALLBACK_CATEGORY)[keyof typeof FALLBACK_CATEGORY];

/**
 * The insert of one movement, written only while its transfer is there and the ledger has its bank charge
 * nowhere else. The guard is the statement itself, so an accept that lands in between never makes the
 * whole Undo fail on the unique bank id, and the charge never ends up in the ledger twice (#191).
 */
function restoreMovement(db: Db, userId: string, transferId: string, row: RestoredRow) {
  const values: Record<string, unknown> = withLiveLinks(row, userId);
  const cells = Object.entries(getTableColumns(transaction)).map(([key, column]) => {
    const value = values[key] ?? null;
    return is(value, SQL) ? value : sql`${sql.param(value, column)}`;
  });
  const isFree = row.externalId ? sql`not ${isRecordedElsewhere(userId, sql`${row.externalId}`)}` : sql`true`;
  return db
    .insert(transaction)
    .select(
      sql`select ${sql.join(cells, sql`, `)} where ${isFree} and exists (
        select 1 from ${transfer} where ${transfer.id} = ${transferId} and ${transfer.userId} = ${userId}
      )`,
    )
    .returning({ id: transaction.id });
}

/** The rows with a category that exists: a deleted one gives its place to a system category, named in `fallback`. */
async function withLiveCategories(db: Db, userId: string, rows: RestoredRow[]) {
  const ids = rows.map((row) => row.categoryId);
  const live = await db
    .select({ id: category.id })
    .from(category)
    .where(and(eq(category.userId, userId), inArray(category.id, ids)));
  const liveIds = new Set(live.map((row) => row.id));
  const restored: { row: RestoredRow; fallback: FallbackCategory | null }[] = [];
  for (const row of rows) {
    const fallback = liveIds.has(row.categoryId) ? null : FALLBACK_CATEGORY[countedType(row)];
    const categoryId = fallback ? await systemCategoryId(db, userId, fallback) : row.categoryId;
    restored.push({ row: { ...row, categoryId }, fallback });
  }
  return restored;
}

/**
 * Points the inbox rows of a bank movement at it again: converting deleted the movement, and the foreign
 * key emptied their link. The bank's own id is what an accept links them by (`bank-sync/accept-rows.ts`),
 * so conversions made before this rule get their link back too. The movement is read by that id, never
 * assumed: one accepted again since keeps its place, and one that is in no movement stays unlinked.
 */
const relinkInboxRows = (db: Db, userId: string, externalId: string) =>
  db
    .update(bankSyncRow)
    .set({
      transactionId: sql`(
        select ${transaction.id} from ${transaction}
        where ${transaction.userId} = ${userId} and ${transaction.externalId} = ${externalId}
      )`,
    })
    .where(
      and(
        eq(bankSyncRow.userId, userId),
        eq(bankSyncRow.externalId, externalId),
        eq(bankSyncRow.status, 'accepted'),
        isNull(bankSyncRow.transactionId),
        isNull(bankSyncRow.transferId),
      ),
    );

/**
 * Puts back the movements a conversion deleted (S5). The transfer goes and the movements return as they
 * were, ids included, with the links that still exist (#167); one whose category was deleted goes to
 * "Other expenses" / "Other income", named in `fallbackCategories`. Only a conversion can be undone: a transfer
 * the user created by hand has no movements to restore.
 *
 * A movement whose bank charge is in the ledger again (accepted a second time after reconnecting the bank)
 * is not restored: the one the user has now stays, and `alreadyRecorded` counts it (#191).
 *
 * Any change made to the transfer since is discarded with it. One that settled a recurring transfer puts its
 * due date back, as deleting it does (#242).
 */
export async function undoTransferConversion(db: Db, userId: string, id: string) {
  const row = found(
    await db
      .select({
        id: transfer.id,
        convertedFrom: transfer.convertedFrom,
        recurringTransferId: transfer.recurringTransferId,
        paidDueOn: transfer.paidDueOn,
      })
      .from(transfer)
      .where(and(eq(transfer.id, id), eq(transfer.userId, userId)))
      .get(),
    'transfer_not_found',
  );
  const snapshot = parseConvertedFrom(row.convertedFrom);
  const movements = await withLiveCategories(db, userId, restoredRows(snapshot, userId));
  const restores = movements.map((movement) => restoreMovement(db, userId, id, movement.row));
  const relinks = snapshot.movements.flatMap(({ externalId }) =>
    externalId ? [relinkInboxRows(db, userId, externalId)] : [],
  );
  // A charge that joined the transfer later has no movement to go back to, so it waits in the inbox again.
  const chargesAgain = db
    .update(bankSyncRow)
    .set({ status: 'pending', transferId: null, pairRowId: null })
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.transferId, id)));
  const reopen = await reopenTransferDueDate(db, userId, row);
  // One batch: the movements and their links come back exactly when the transfer that replaced them goes.
  const statements = [
    ...restores,
    ...relinks,
    chargesAgain,
    ...(reopen ? [reopen.statement] : []),
    db.delete(transaction).where(and(eq(transaction.transferId, id), eq(transaction.userId, userId))),
    db
      .delete(transfer)
      .where(and(eq(transfer.id, id), eq(transfer.userId, userId)))
      .returning({ id: transfer.id }),
  ];
  const guard = openSourcesGuard(db, userId, { sources: snapshot.movements.map(sourceRefOf), transferIds: [id] });
  const [, ...results] = (await db.batch([guard, ...statements])) as unknown as [unknown, ...{ id: string }[][]];
  // Another request undid or deleted it first, so this one wrote nothing.
  if (results.at(-1)!.length === 0) throw new AppError('transfer_not_found', 404);
  const back = movements.filter((_, index) => results[index]!.length > 0);
  return {
    id,
    restored: back.length,
    alreadyRecorded: movements.length - back.length,
    fallbackCategories: [...new Set(back.flatMap(({ fallback }) => fallback ?? []))],
  };
}
