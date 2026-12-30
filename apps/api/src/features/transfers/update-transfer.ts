import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { fromCents, moneyAmount, toCents } from '../../shared/money';
import { openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceColumns, type SourceRef } from '../accounts/source';
import { category } from '../categories/category.schema';
import { systemCategoryId } from '../categories/system-categories';
import { transaction } from '../transactions/transaction.schema';
import { linesAfterEdit } from './bank-lines';
import { createTransferInput, transferRows, type CreateTransferInput } from './create-transfer';
import { mergeTransferUpdate, type TransferPatch } from './merge-transfer-update';
import { transfer } from './transfer.schema';

export const updateTransferInput = createTransferInput.partial().extend({
  note: z.string().trim().max(200).nullable().optional().describe('null removes the note'),
  fee: moneyAmount.nullable().optional().describe('null removes the fee'),
});

export type UpdateTransferInput = z.infer<typeof updateTransferInput>;

/** The MCP tool has no path to take the id from, so it carries it in the input. */
export const updateTransferToolInput = updateTransferInput.extend({ id: z.string().min(1) });

/** The fields that decide what the transfer moved. Anything else changes no balance. */
const sameSource = (a: SourceRef, b: SourceRef) => a.type === b.type && a.id === b.id;

/**
 * A transfer of this user, read back in the shape create validates: the stored sent amount leaves
 * the fee and the FX difference out, because they are its linked entries.
 */
async function currentTransfer(db: Db, userId: string, id: string) {
  const row = found(
    await db
      .select()
      .from(transfer)
      .where(and(eq(transfer.id, id), eq(transfer.userId, userId)))
      .get(),
    'transfer_not_found',
  );
  const fxRows = await db
    .select({ type: transaction.type, amountCents: transaction.amountCents })
    .from(transaction)
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .where(
      and(
        eq(transaction.transferId, id),
        eq(transaction.userId, userId),
        inArray(category.systemKey, ['fx_loss', 'fx_gain']),
      ),
    );
  const fx = fxRows.reduce(
    (sum, entry) => sum + (entry.type === 'expense' ? entry.amountCents : -entry.amountCents),
    0,
  );
  const input: CreateTransferInput = {
    from: row.fromProductId
      ? { type: 'product', id: row.fromProductId }
      : { type: 'cash_wallet', id: row.fromCashWalletId! },
    to: row.toProductId
      ? { type: 'product', id: row.toProductId }
      : row.toCashWalletId
        ? { type: 'cash_wallet', id: row.toCashWalletId }
        : { type: 'card', id: row.toCardId! },
    amount: fromCents(row.sentAmountCents + fx),
    receivedAmount: fromCents(row.receivedAmountCents),
    debtCurrency: row.toCardId ? row.receivedCurrency : undefined,
    fee: row.feeCents === null ? undefined : fromCents(row.feeCents),
    note: row.note ?? undefined,
    sentAt: row.sentAt.toISOString(),
    inTransit: row.receivedAt === null ? true : undefined,
  };
  return { row, input, fx };
}

/** What determines the transfer principal and its FX cost basis, not its fee. */
const movesMoney = (merged: CreateTransferInput, current: CreateTransferInput, crossCurrency: boolean) =>
  merged.amount !== current.amount ||
  (crossCurrency && merged.receivedAmount !== current.receivedAmount) ||
  (current.to.type === 'card' && merged.debtCurrency !== current.debtCurrency) ||
  !sameSource(merged.from, current.from) ||
  !sameSource(merged.to, current.to);

/**
 * When the money arrives after an edit. An arrival recorded apart keeps its date; one that arrived the
 * moment it left moves with the sending, or a new date would leave it days in transit.
 */
function editedArrival(row: typeof transfer.$inferSelect, inTransit: boolean | undefined, sentAt: Date) {
  if (inTransit === true) return null;
  const arrivedAtOnce = row.receivedAt?.getTime() === row.sentAt.getTime();
  if (arrivedAtOnce || (!row.receivedAt && inTransit === false)) return sentAt;
  return row.receivedAt;
}

/**
 * Changes a transfer. A field that moves money rewrites the transfer from the merged values, so the
 * fee and the FX difference follow the new amount and the balances read the payment as if the old
 * one had never existed. Fee, note and date edits preserve the original cost basis and FX entry.
 */
export async function updateTransfer(db: Db, userId: string, id: string, patch: UpdateTransferInput) {
  const { row, input: current, fx } = await currentTransfer(db, userId, id);
  let effective = patch;
  if (patch.from) {
    const [before, after] = await Promise.all([
      resolveSource(db, userId, current.from),
      resolveSource(db, userId, patch.from),
    ]);
    if (before.currency !== after.currency) {
      if (patch.amount === undefined) throw new AppError('amount_required');
      // A fee is charged in the origin's currency: the old one means nothing in the new one.
      if (patch.fee === undefined) effective = { ...patch, fee: null };
    }
  }

  const merged = mergeTransferUpdate(current, effective as TransferPatch);
  const sentAt = merged.sentAt ? new Date(merged.sentAt) : row.sentAt;
  const receivedAt = editedArrival(row, merged.inTransit, sentAt);
  if (receivedAt && receivedAt < sentAt) throw new AppError('invalid_input', 400);
  if (movesMoney(merged, current, row.sentCurrency !== row.receivedCurrency)) {
    return rewrite(db, userId, id, receivedAt, merged, {
      bankLines: linesAfterEdit(row.bankLines, {
        from: !sameSource(merged.from, current.from),
        to: !sameSource(merged.to, current.to),
      }),
    });
  }

  const feeCents = merged.fee === undefined ? null : toCents(merged.fee);
  const fee = feeCents === null ? null : fromCents(feeCents);
  const fields: Partial<typeof transfer.$inferInsert> = {};
  if ((merged.note ?? null) !== row.note) fields.note = merged.note ?? null;
  if (sentAt.getTime() !== row.sentAt.getTime()) fields.sentAt = sentAt;
  if ((receivedAt?.getTime() ?? null) !== (row.receivedAt?.getTime() ?? null)) fields.receivedAt = receivedAt;
  if (feeCents !== row.feeCents) fields.feeCents = feeCents;
  if (Object.keys(fields).length === 0) return { id, fxDifference: fx / 100, fee };

  const linked = and(eq(transaction.transferId, id), eq(transaction.userId, userId));
  const owned = and(eq(transfer.id, id), eq(transfer.userId, userId));
  // The note is the only field here that moves no money and no date, so a closed account lets it change.
  if (Object.keys(fields).every((field) => field === 'note')) {
    await db.update(transfer).set(fields).where(owned);
    return { id, fxDifference: fx / 100, fee };
  }
  const guard = openSourcesGuard(db, userId, { transferIds: [id] });
  const batch = [
    // The fee and FX entries sit on the day the money left.
    ...(fields.sentAt ? [db.update(transaction).set({ occurredAt: sentAt }).where(linked)] : []),
  ];
  if (fields.feeCents !== undefined) {
    const categoryId = await systemCategoryId(db, userId, 'bank_fees');
    await db.batch([
      guard,
      db.update(transfer).set(fields).where(owned),
      ...batch,
      db.delete(transaction).where(and(linked, eq(transaction.categoryId, categoryId))),
      ...(feeCents === null
        ? []
        : [
            db.insert(transaction).values({
              userId,
              type: 'expense',
              amountCents: feeCents,
              currency: row.sentCurrency,
              ...sourceColumns(current.from),
              categoryId,
              transferId: id,
              occurredAt: sentAt,
            }),
          ]),
    ]);
  } else {
    await db.batch([guard, db.update(transfer).set(fields).where(owned), ...batch]);
  }
  return { id, fxDifference: fx / 100, fee };
}

/** Writes the transfer and its linked entries again, so the fee and the FX difference follow the new values. */
async function rewrite(
  db: Db,
  userId: string,
  id: string,
  receivedAt: Date | null,
  merged: CreateTransferInput,
  kept: Pick<typeof transfer.$inferInsert, 'bankLines'>,
) {
  const { values, linked, fxDifference, feeCents } = await transferRows(db, userId, id, merged, {
    excludeTransferId: id,
    // An arrival already recorded keeps its date; a new sending date does not move it.
    receivedAt,
  });
  const { id: _id, userId: _userId, ...fields } = values;
  await db.batch([
    openSourcesGuard(db, userId, { sources: [merged.from, merged.to], transferIds: [id] }),
    db
      .update(transfer)
      .set({ ...fields, ...kept })
      .where(and(eq(transfer.id, id), eq(transfer.userId, userId))),
    db.delete(transaction).where(and(eq(transaction.transferId, id), eq(transaction.userId, userId))),
    ...(linked.length ? [db.insert(transaction).values(linked)] : []),
  ]);
  return { id, fxDifference: fxDifference / 100, fee: feeCents === null ? null : feeCents / 100 };
}
