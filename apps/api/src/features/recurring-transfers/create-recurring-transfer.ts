import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, todayIn } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import { currencyCode } from '../../shared/money';
import { openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceColumns, sourceKey } from '../accounts/source';
import { requireSettings } from '../settings/get-settings';
import { RECURRING_TRANSFER_FREQUENCIES, recurringTransfer } from './recurring-transfer.schema';

/** Where a recurring transfer starts or ends: a product or a cash wallet, never a card (S3). */
export const recurringTransferSide = z.object({
  type: z.enum(['product', 'cash_wallet']).describe('A product or a cash wallet; never a card'),
  id: z.string().min(1),
});

export const createRecurringTransferInput = z.object({
  name: z.string().trim().min(1).max(80),
  amountCents: z.number().int().positive().describe('Integer cents, positive'),
  currency: currencyCode,
  from: recurringTransferSide.describe("Origin: one of the user's own products or cash wallets"),
  to: recurringTransferSide.describe("Destination: one of the user's own products or cash wallets"),
  frequency: z.enum(RECURRING_TRANSFER_FREQUENCIES),
  startsOn: isoDate.optional().describe('First due date, YYYY-MM-DD; defaults to today (user timezone)'),
});

export type CreateRecurringTransferInput = z.infer<typeof createRecurringTransferInput>;

/** Defines a transfer that repeats. It records nothing now: each due date waits for the user to confirm it. */
export async function createRecurringTransfer(db: Db, userId: string, input: CreateRecurringTransferInput) {
  const settings = await requireSettings(db, userId);
  const [from, to] = await Promise.all([resolveSource(db, userId, input.from), resolveSource(db, userId, input.to)]);
  if (sourceKey(from.ref) === sourceKey(to.ref)) throw new AppError('same_source');
  // One fixed amount in one currency: a cross-currency transfer would need the amount that arrived,
  // which this definition does not carry. The confirmation writes a plain transfer between the two.
  if (from.currency !== input.currency || to.currency !== input.currency) throw new AppError('invalid_input', 400);

  const origin = sourceColumns(from.ref);
  const destination = sourceColumns(to.ref);
  const startsOn = input.startsOn ?? todayIn(settings.timezone);
  const insert = db
    .insert(recurringTransfer)
    .values({
      userId,
      name: input.name,
      amountCents: input.amountCents,
      currency: input.currency,
      fromProductId: origin.productId,
      fromCashWalletId: origin.cashWalletId,
      toProductId: destination.productId,
      toCashWalletId: destination.cashWalletId,
      frequency: input.frequency,
      startsOn,
      nextDueOn: startsOn,
    })
    .returning();
  const [, [row]] = await db.batch([openSourcesGuard(db, userId, { sources: [input.from, input.to] }), insert]);
  return { id: row!.id, nextDueOn: row!.nextDueOn };
}
