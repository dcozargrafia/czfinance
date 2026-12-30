import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { recognizeRecurringTransfer } from '../recurring-transfers/recognize-recurring-transfer';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { getSettings } from '../settings/get-settings';
import { transfer } from './transfer.schema';

/** The due date a transfer just settled, to tell the user: which one, and when the next is. */
export type SettledRecurring = { name: string; dueOn: string; nextDueOn: string };

/**
 * The recurring transfer that a transfer just written was the payment of (#242), so it does not wait
 * beside it. The rule and its best effort are the inbox's (`recognizeRecurringTransfer`); deleting or
 * undoing the transfer puts the date back.
 */
export async function settleRecurringTransfer(
  db: Db,
  userId: string,
  written: typeof transfer.$inferInsert,
): Promise<SettledRecurring | null> {
  // A recurring transfer never ends at a card, and moves one amount in one currency.
  if (written.toCardId || written.sentCurrency !== written.receivedCurrency) return null;
  const settings = await getSettings(db, userId);
  if (!settings) return null;
  const recognized = await recognizeRecurringTransfer(db, userId, written.id!, {
    fromProductId: written.fromProductId ?? null,
    fromCashWalletId: written.fromCashWalletId ?? null,
    toProductId: written.toProductId ?? null,
    toCashWalletId: written.toCashWalletId ?? null,
    amountCents: written.sentAmountCents,
    currency: written.sentCurrency,
    bookedOn: todayIn(settings.timezone, written.sentAt),
  });
  if (!recognized) return null;
  const settled = await db
    .select({ name: recurringTransfer.name, dueOn: transfer.paidDueOn })
    .from(transfer)
    .innerJoin(recurringTransfer, eq(recurringTransfer.id, transfer.recurringTransferId))
    .where(and(eq(transfer.id, written.id!), eq(transfer.userId, userId), eq(recurringTransfer.userId, userId)))
    .get();
  return settled?.dueOn ? { name: settled.name, dueOn: settled.dueOn, nextDueOn: recognized.nextDueOn } : null;
}
