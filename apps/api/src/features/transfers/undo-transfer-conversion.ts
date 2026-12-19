import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { found } from '../../shared/errors';
import { transaction } from '../transactions/transaction.schema';
import { parseConvertedFrom, restoredRows } from './converted-movements';
import { transfer } from './transfer.schema';

export const undoTransferConversionInput = z.object({ id: z.string().min(1) });

/**
 * Puts back the movements a conversion deleted (S5). The transfer goes and the movements return exactly
 * as they were, ids included, so anything that pointed at them points where it did before. Only a
 * conversion can be undone: a transfer the user created by hand has no movements to restore.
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
  // One batch: the movements come back exactly when the transfer it replaced goes.
  await db.batch([
    db.insert(transaction).values(restoredRows(snapshot, userId)),
    db.delete(transaction).where(and(eq(transaction.transferId, id), eq(transaction.userId, userId))),
    db.delete(transfer).where(and(eq(transfer.id, id), eq(transfer.userId, userId))),
  ]);
  return { id, restored: snapshot.movements.length };
}
