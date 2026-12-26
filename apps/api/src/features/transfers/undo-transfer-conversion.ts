import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { found } from '../../shared/errors';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { transaction } from '../transactions/transaction.schema';
import { parseConvertedFrom, restoredRows } from './converted-movements';
import { transfer } from './transfer.schema';

export const undoTransferConversionInput = z.object({ id: z.string().min(1) });

type RestoredRow = ReturnType<typeof restoredRows>[number];

/**
 * The row without the recurring definitions deleted since: the same `set null` the database applies to a
 * movement in the ledger, which it cannot apply to an id kept in JSON. Read inside the insert itself, so
 * a definition deleted at the same time never breaks it.
 */
const withLiveLinks = (row: RestoredRow, userId: string) => ({
  ...row,
  recurringExpenseId: sql`(select ${recurringExpense.id} from ${recurringExpense} where ${recurringExpense.id} = ${row.recurringExpenseId ?? null} and ${recurringExpense.userId} = ${userId})`,
  recurringTransferId: sql`(select ${recurringTransfer.id} from ${recurringTransfer} where ${recurringTransfer.id} = ${row.recurringTransferId ?? null} and ${recurringTransfer.userId} = ${userId})`,
});

/**
 * Points the inbox rows of a bank movement at it again: converting deleted the movement, and the foreign
 * key emptied their link. The bank's own id is what an accept links them by (`bank-sync/accept-rows.ts`),
 * so conversions made before this rule get their link back too.
 */
const relinkInboxRows = (db: Db, userId: string, movement: { id: string; externalId: string }) =>
  db
    .update(bankSyncRow)
    .set({ transactionId: movement.id })
    .where(
      and(
        eq(bankSyncRow.userId, userId),
        eq(bankSyncRow.externalId, movement.externalId),
        eq(bankSyncRow.status, 'accepted'),
        isNull(bankSyncRow.transactionId),
        isNull(bankSyncRow.transferId),
      ),
    );

/**
 * Puts back the movements a conversion deleted (S5). The transfer goes and the movements return as they
 * were, ids included, with the links that still exist (#167). Only a conversion can be undone: a transfer
 * the user created by hand has no movements to restore.
 *
 * Any change made to the transfer since is discarded with it.
 */
export async function undoTransferConversion(db: Db, userId: string, id: string) {
  const row = found(
    await db
      .select({ convertedFrom: transfer.convertedFrom })
      .from(transfer)
      .where(and(eq(transfer.id, id), eq(transfer.userId, userId)))
      .get(),
    'transfer_not_found',
  );
  const snapshot = parseConvertedFrom(row.convertedFrom);
  const rows = restoredRows(snapshot, userId);
  const relinks = snapshot.movements.flatMap(({ id: movementId, externalId }) =>
    externalId ? [relinkInboxRows(db, userId, { id: movementId, externalId })] : [],
  );
  // One batch: the movements and their links come back exactly when the transfer that replaced them goes.
  await db.batch([
    db.insert(transaction).values(rows.map((row) => withLiveLinks(row, userId))),
    ...relinks,
    db.delete(transaction).where(and(eq(transaction.transferId, id), eq(transaction.userId, userId))),
    db.delete(transfer).where(and(eq(transfer.id, id), eq(transfer.userId, userId))),
  ]);
  return { id, restored: snapshot.movements.length };
}
