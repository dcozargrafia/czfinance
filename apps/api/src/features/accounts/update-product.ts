import { and, eq, notExists, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { currencyCode } from '../../shared/money';
import { balanceAdjustment } from '../balance-adjustments/balance-adjustment.schema';
import { assertCurrencyEnabled } from '../settings/get-settings';
import { transaction } from '../transactions/transaction.schema';
import { transfer } from '../transfers/transfer.schema';
import { PRODUCT_TYPES, YIELD_PAYOUTS, card, product } from './account.schema';
import { pocketUpdateError } from './pocket-rules';
import { rateBps } from './rate-bps';

export const updateProductInput = z.object({
  type: z.enum(PRODUCT_TYPES).optional(),
  name: z.string().trim().min(1).max(80).optional(),
  currency: currencyCode.optional(),
  annualRateBps: rateBps.nullable().optional(),
  yieldPayout: z.enum(YIELD_PAYOUTS).nullable().optional(),
});

export async function updateProduct(db: Db, userId: string, id: string, input: z.infer<typeof updateProductInput>) {
  const existing = found(
    await db
      .select()
      .from(product)
      .where(and(eq(product.id, id), eq(product.userId, userId)))
      .get(),
    'product_not_found',
  );
  if (Object.keys(input).length === 0) return existing;
  if (input.currency) await assertCurrencyEnabled(db, userId, input.currency);
  // A product with pockets inside it keeps its currency: the pockets are in the parent's currency.
  const hasPockets =
    existing.type !== 'pocket' &&
    (await db
      .select({ id: product.id })
      .from(product)
      .where(and(eq(product.parentProductId, id), eq(product.userId, userId)))
      .get()) !== undefined;
  const error = pocketUpdateError(existing, input, hasPockets);
  if (error) throw new AppError(error, 400);

  const [row] = await db
    .update(product)
    .set(input)
    .where(
      and(
        eq(product.id, id),
        eq(product.userId, userId),
        input.currency ? or(eq(product.currency, input.currency), currencyUnlocked(db, userId, id)) : undefined,
      ),
    )
    .returning();
  if (!row && input.currency) throw new AppError('product_currency_locked', 409);
  return found(row, 'product_not_found');
}

// Check references in the write so one inserted after the product read still locks its currency.
function currencyUnlocked(db: Db, userId: string, id: string) {
  return and(
    notExists(
      db
        .select({ id: transaction.id })
        .from(transaction)
        .where(and(eq(transaction.userId, userId), eq(transaction.productId, id))),
    ),
    notExists(
      db
        .select({ id: balanceAdjustment.id })
        .from(balanceAdjustment)
        .where(and(eq(balanceAdjustment.userId, userId), eq(balanceAdjustment.productId, id))),
    ),
    notExists(
      db
        .select({ id: transfer.id })
        .from(transfer)
        .where(and(eq(transfer.userId, userId), or(eq(transfer.fromProductId, id), eq(transfer.toProductId, id)))),
    ),
    notExists(
      db
        .select({ id: card.id })
        .from(card)
        .where(and(eq(card.userId, userId), eq(card.productId, id))),
    ),
  );
}
