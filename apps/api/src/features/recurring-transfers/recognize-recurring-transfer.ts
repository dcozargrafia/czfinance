import { and, eq, gte, isNull, lte, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import { log } from '../../shared/log';
import { transfer } from '../transfers/transfer.schema';
import { advanceRecurringTransfer } from './advance';
import { recurringTransfer } from './recurring-transfer.schema';

/**
 * How many days either side of the booked day a due date may sit and still be the movement the bank
 * brought. The inbox pairs two legs at most one day apart, but the bank books the legs of a scheduled
 * transfer a few days around its day: a transfer set for a Friday can be booked on the Monday after,
 * and a bank holiday moves it further. Three days covers a weekend plus one bank holiday without
 * reaching the neighbouring month's occurrence of a monthly row.
 */
const DUE_WINDOW_DAYS = 3;

/** The transfer an inbox accept just wrote, as the recurring definition compares it. */
export type BookedTransfer = {
  fromProductId: string | null;
  fromCashWalletId: string | null;
  toProductId: string | null;
  toCashWalletId: string | null;
  amountCents: number;
  currency: string;
  /** The calendar date the bank booked the movement, YYYY-MM-DD. */
  bookedOn: string;
};

/** The calendar date `days` away from `day`, in UTC so no timezone can move the day. */
const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/**
 * Whether a due date sits close enough to the day the bank booked the money to be the one that
 * movement paid. Undo reads the same window in reverse, to tell a row nobody moved since from one
 * the user already confirmed or skipped.
 */
export const inDueWindow = (dueOn: string, bookedOn: string): boolean =>
  dueOn >= shiftDay(bookedOn, -DUE_WINDOW_DAYS) && dueOn <= shiftDay(bookedOn, DUE_WINDOW_DAYS);

/** One side of a transfer compared as it is stored: `eq` never matches the side that is not there. */
const sameSide = (column: SQLiteColumn, value: string | null): SQL =>
  value === null ? isNull(column) : eq(column, value);

/**
 * The recurring transfer this booked transfer settles, if exactly one is waiting for it (S2).
 *
 * It never books anything: the caller accepted the pair or converted the row, and this only says
 * which due date that movement paid. The due date is within a few days of the day the bank booked
 * it, the amount and currency are the same, and both sides are the row's own sources.
 *
 * Best effort by contract: the transfer is already written, so a lost race with a manual
 * confirmation (or any other failure) is logged and never turned into an error for the user, and the
 * transfer simply stays a plain transfer.
 */
export async function recognizeRecurringTransfer(
  db: Db,
  userId: string,
  transferId: string,
  booked: BookedTransfer,
): Promise<{ recurringTransferId: string; nextDueOn: string } | null> {
  try {
    const candidates = await db
      .select()
      .from(recurringTransfer)
      .where(
        and(
          eq(recurringTransfer.userId, userId),
          eq(recurringTransfer.active, true),
          eq(recurringTransfer.currency, booked.currency),
          eq(recurringTransfer.amountCents, booked.amountCents),
          sameSide(recurringTransfer.fromProductId, booked.fromProductId),
          sameSide(recurringTransfer.fromCashWalletId, booked.fromCashWalletId),
          sameSide(recurringTransfer.toProductId, booked.toProductId),
          sameSide(recurringTransfer.toCashWalletId, booked.toCashWalletId),
          gte(recurringTransfer.nextDueOn, shiftDay(booked.bookedOn, -DUE_WINDOW_DAYS)),
          lte(recurringTransfer.nextDueOn, shiftDay(booked.bookedOn, DUE_WINDOW_DAYS)),
        ),
      );
    // Two definitions due for the same movement: advancing one of them would be a guess, so neither moves.
    if (candidates.length > 1) {
      log.info('recurring_transfer_recognition_ambiguous', {
        userId,
        transferId,
        candidates: candidates.map((row) => row.id),
      });
      return null;
    }
    const [due] = candidates;
    if (!due) return null;
    const nextDueOn = await advanceRecurringTransfer(db, userId, due);
    await db
      .update(transfer)
      .set({ recurringTransferId: due.id })
      .where(and(eq(transfer.id, transferId), eq(transfer.userId, userId)));
    return { recurringTransferId: due.id, nextDueOn };
  } catch (error) {
    log.error('recurring_transfer_recognition_failed', { userId, transferId, error });
    return null;
  }
}
