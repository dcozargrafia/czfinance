import { and, eq, not, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { startOfDayIn } from '../../shared/day-range';
import { AppError, found } from '../../shared/errors';
import { shiftDay } from '../recurring-expenses/bill-match';
import { requireSettings } from '../settings/get-settings';
import { inboxLine, joinedFields, sideTaken } from '../transfers/bank-lines';
import { transfer } from '../transfers/transfer.schema';
import { absorbedLegMatch } from './absorbed-leg';
import { bankSyncRow } from './bank-sync-row.schema';
import { pendingRow } from './pending-row';

export const acceptIntoTransferInput = z
  .object({
    rowId: z.string().min(1).describe('The waiting row that is the other leg of a transfer already booked'),
    transferId: z.string().min(1).describe('The transfer that already holds its other leg'),
  })
  .describe('The leg a later sync brought, carried into the transfer it belongs to');

export type AcceptIntoTransferInput = z.infer<typeof acceptIntoTransferInput>;

/**
 * Carries a waiting row into the transfer that already holds its other leg (S3), writing NOTHING to the
 * ledger: the money left and arrived once and the transfer already counts it, so a movement or a second
 * transfer would count it twice (D3, S8). The row is marked, and the transfer remembers its bank id (#220).
 *
 * As in `accept-pair.ts` the guard IS the statement: the rule is checked once to refuse a row that does
 * not match with its own code, and again inside the update that marks it, so a leg booked away or undone in between
 * leaves the row waiting instead of joining nothing.
 */
export async function acceptIntoTransfer(
  db: Db,
  userId: string,
  input: AcceptIntoTransferInput,
): Promise<{ transferId: string }> {
  const row = found(await pendingRow(db, userId, input.rowId), 'bank_sync_row_not_found');
  if (!(await absorbedLegMatch(db, userId, row.id, input.transferId).get())) {
    throw new AppError('bank_sync_row_transfer_mismatch');
  }
  const { timezone } = await requireSettings(db, userId);
  const stillMatches = sql`exists ${absorbedLegMatch(db, userId, row.id, input.transferId)}`;
  const claim = db
    .update(bankSyncRow)
    .set({ status: 'accepted', transferId: input.transferId })
    .where(
      and(eq(bankSyncRow.id, row.id), eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending'), stillMatches),
    )
    .toSQL();
  const line = inboxLine(row, false);
  const remember = db
    .update(transfer)
    .set(
      joinedFields(line, row.externalId, {
        start: startOfDayIn(timezone, row.bookedOn),
        end: startOfDayIn(timezone, shiftDay(row.bookedOn, 1)),
      }),
    )
    .where(
      and(
        eq(transfer.id, input.transferId),
        eq(transfer.userId, userId),
        not(sideTaken(line.side)),
        sql`exists (
          select 1 from ${bankSyncRow}
          where ${bankSyncRow.id} = ${row.id} and ${bankSyncRow.userId} = ${userId} and ${bankSyncRow.transferId} = ${input.transferId}
        )`,
      ),
    )
    .toSQL();
  // The row is marked first, and the transfer remembers its line only when this request marked it.
  const [marked] = await db.$client.batch(
    [claim, remember].map(({ sql, params }) => db.$client.prepare(sql).bind(...params)),
  );
  // Nothing was marked: the leg it matched is gone, so there is no transfer left to join.
  if (!marked?.meta.changes) throw new AppError('bank_sync_row_not_found');
  return { transferId: input.transferId };
}
