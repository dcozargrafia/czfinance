import { asc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db';
import { fromCents } from '../../shared/money';
import { cashWallet, product } from '../accounts/account.schema';
import { reopenedDueDate } from '../recurring-expenses/next-due-date';
import { recurringTransfer } from './recurring-transfer.schema';

// Both sides are the same two tables, so each one needs its own alias.
const fromProduct = alias(product, 'from_product');
const fromWallet = alias(cashWallet, 'from_wallet');
const toProduct = alias(product, 'to_product');
const toWallet = alias(cashWallet, 'to_wallet');

/** The caller's recurring transfers, soonest due first. It never returns another user's rows. */
export async function listRecurringTransfers(db: Db, userId: string) {
  const rows = await db
    .select({
      item: recurringTransfer,
      fromProductName: fromProduct.name,
      fromWalletName: fromWallet.name,
      toProductName: toProduct.name,
      toWalletName: toWallet.name,
    })
    .from(recurringTransfer)
    .leftJoin(fromProduct, eq(fromProduct.id, recurringTransfer.fromProductId))
    .leftJoin(fromWallet, eq(fromWallet.id, recurringTransfer.fromCashWalletId))
    .leftJoin(toProduct, eq(toProduct.id, recurringTransfer.toProductId))
    .leftJoin(toWallet, eq(toWallet.id, recurringTransfer.toCashWalletId))
    .where(eq(recurringTransfer.userId, userId))
    .orderBy(asc(recurringTransfer.nextDueOn));

  return rows.map(({ item, ...j }) => ({
    id: item.id,
    name: item.name,
    amount: fromCents(item.amountCents),
    currency: item.currency,
    from: item.fromProductId
      ? { type: 'product' as const, id: item.fromProductId, name: j.fromProductName ?? '' }
      : { type: 'cash_wallet' as const, id: item.fromCashWalletId!, name: j.fromWalletName ?? '' },
    to: item.toProductId
      ? { type: 'product' as const, id: item.toProductId, name: j.toProductName ?? '' }
      : { type: 'cash_wallet' as const, id: item.toCashWalletId!, name: j.toWalletName ?? '' },
    frequency: item.frequency,
    startsOn: item.startsOn,
    nextDueOn: item.nextDueOn,
    active: item.active,
    /** The skipped due date that can still come back; null once another one is settled. */
    undoableSkip: reopenedDueDate(item, item.skippedOn),
  }));
}
