import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import type { Db } from '../../db';
import { fromCents } from '../../shared/money';
import { afterCursor, cutPage, pageCursor, rowIdOf } from '../../shared/page-cursor';
import { bank, bankAccount, card, cashWallet, product } from '../accounts/account.schema';
import { category } from '../categories/category.schema';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema';
import { reopenedDueDate } from '../recurring-expenses/next-due-date';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { transaction } from '../transactions/transaction.schema';
import { isBookedByInbox } from './bank-lines';
import { bankChargesOf, type BankCharges } from './bank-charges';
import { transferType, TRANSFER_TYPES } from './transfer-type';
import { transfer } from './transfer.schema';

export const listTransfersInput = z.object({
  inTransit: z.boolean().optional().describe('Only transfers not yet arrived'),
  type: z.enum(TRANSFER_TYPES).optional(),
  limit: z.number().int().min(1).max(200).optional().describe('Defaults to 50'),
  cursor: pageCursor.optional(),
});

const fromProduct = alias(product, 'from_product');
const fromAccount = alias(bankAccount, 'from_account');
const fromBank = alias(bank, 'from_bank');
const fromWallet = alias(cashWallet, 'from_wallet');
const toProduct = alias(product, 'to_product');
const toAccount = alias(bankAccount, 'to_account');
const toBank = alias(bank, 'to_bank');
const toWallet = alias(cashWallet, 'to_wallet');
const toCardProduct = alias(product, 'to_card_product');
const toCardAccount = alias(bankAccount, 'to_card_account');
const toCardBank = alias(bank, 'to_card_bank');

// Mirror transferType and the source selection below. SQLite IS matches null bank IDs too.
const typeFilter = sql`case
  when nullif(${transfer.toProductId}, '') is null and nullif(${transfer.toCashWalletId}, '') is null then 'card_payment'
  when nullif(${transfer.toProductId}, '') is null then
    case when ${transfer.fromProductId} <> '' then 'withdrawal' else 'cash_exchange' end
  when nullif(${transfer.fromProductId}, '') is null then 'deposit'
  when ${fromAccount.bankId} is coalesce(${toAccount.bankId}, ${toCardAccount.bankId}) then 'own_same_bank'
  else 'own_other_bank'
end`;

/** One page, newest first, and the cursor of the next one: null when there are no more rows. */
export async function listTransfersPage(db: Db, userId: string, input: z.infer<typeof listTransfersInput>) {
  const limit = input.limit ?? 50;
  const rows = await db
    .select({
      transfer,
      rowId: rowIdOf(transfer),
      fromName: fromProduct.name,
      fromWalletName: fromWallet.name,
      fromBankId: fromAccount.bankId,
      fromBankName: fromBank.name,
      fromLast4: fromAccount.last4,
      toName: toProduct.name,
      toWalletName: toWallet.name,
      toCardName: card.name,
      toBankId: toAccount.bankId,
      toBankName: toBank.name,
      toLast4: toAccount.last4,
      toCardBankId: toCardAccount.bankId,
      toCardBankName: toCardBank.name,
      toCardOwnLast4: card.last4,
      schedule: recurringTransfer,
    })
    .from(transfer)
    // Every join hangs off an id taken from the user's own transfer row, so no other user's
    // bank or bank account can be pulled in.
    .leftJoin(fromProduct, eq(fromProduct.id, transfer.fromProductId))
    .leftJoin(fromAccount, eq(fromAccount.id, fromProduct.bankAccountId))
    .leftJoin(fromBank, eq(fromBank.id, fromAccount.bankId))
    .leftJoin(fromWallet, eq(fromWallet.id, transfer.fromCashWalletId))
    .leftJoin(toProduct, eq(toProduct.id, transfer.toProductId))
    .leftJoin(toAccount, eq(toAccount.id, toProduct.bankAccountId))
    .leftJoin(toBank, eq(toBank.id, toAccount.bankId))
    .leftJoin(toWallet, eq(toWallet.id, transfer.toCashWalletId))
    .leftJoin(card, eq(card.id, transfer.toCardId))
    .leftJoin(toCardProduct, eq(toCardProduct.id, card.productId))
    .leftJoin(toCardAccount, eq(toCardAccount.id, toCardProduct.bankAccountId))
    .leftJoin(toCardBank, eq(toCardBank.id, toCardAccount.bankId))
    .leftJoin(
      recurringTransfer,
      and(eq(recurringTransfer.id, transfer.recurringTransferId), eq(recurringTransfer.userId, userId)),
    )
    .where(
      and(
        eq(transfer.userId, userId),
        input.inTransit ? isNull(transfer.receivedAt) : undefined,
        input.type ? eq(typeFilter, input.type) : undefined,
        afterCursor(transfer.sentAt, transfer, input.cursor),
      ),
    )
    .orderBy(desc(transfer.sentAt), desc(rowIdOf(transfer)))
    .limit(limit + 1);
  if (rows.length === 0) return { items: [], nextCursor: null };

  const { page, nextCursor } = cutPage(rows, limit, (row) => ({ at: row.transfer.sentAt, rowId: row.rowId }));

  // FX differences live as linked transactions; add them back to show what was actually paid.
  // Bind the entire page as one JSON array to stay under D1's 100-parameter limit.
  const pageIds = JSON.stringify(page.map(({ transfer }) => transfer.id));
  const fxRows = await db
    .select({ transferId: transaction.transferId, type: transaction.type, amountCents: transaction.amountCents })
    .from(transaction)
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .where(
      and(
        eq(transaction.userId, userId),
        inArray(transaction.transferId, sql`(select value from json_each(${pageIds}))`),
        inArray(category.systemKey, ['fx_loss', 'fx_gain']),
      ),
    );
  const fxByTransfer = new Map(
    fxRows.map((f) => [f.transferId, f.type === 'expense' ? f.amountCents : -f.amountCents]),
  );

  // A transfer that came from the inbox: its rows point at it (S3, S5). Read as a data reference,
  // the way balances/get-balances.ts reads the transfer table.
  const inboxRows = await db
    .selectDistinct({ transferId: bankSyncRow.transferId })
    .from(bankSyncRow)
    .where(
      and(
        eq(bankSyncRow.userId, userId),
        inArray(bankSyncRow.transferId, sql`(select value from json_each(${pageIds}))`),
      ),
    );
  const fromInboxIds = new Set(inboxRows.flatMap((row) => (row.transferId ? [row.transferId] : [])));

  // Most pages have no bank charge, and they skip the query.
  const holding = page.filter(({ transfer: t }) => t.convertedFrom ?? t.bankChargeIds).map(({ transfer: t }) => t.id);
  const charges = holding.length ? await bankChargesOf(db, userId, holding) : new Map<string, BankCharges>();

  const items = page.map(({ transfer: t, ...j }) => {
    const fx = fxByTransfer.get(t.id) ?? 0;
    const fromType = t.fromProductId ? ('product' as const) : ('cash_wallet' as const);
    const toType = t.toProductId
      ? ('product' as const)
      : t.toCashWalletId
        ? ('cash_wallet' as const)
        : ('card' as const);
    return {
      id: t.id,
      type: transferType(
        { type: fromType, bankId: j.fromBankId },
        { type: toType, bankId: j.toBankId ?? j.toCardBankId },
      ),
      from: {
        type: fromType,
        id: (t.fromProductId ?? t.fromCashWalletId)!,
        name: (j.fromName ?? j.fromWalletName)!,
        bankName: j.fromBankName ?? null,
        last4: j.fromLast4 ?? null,
      },
      to: {
        type: toType,
        id: (t.toProductId ?? t.toCashWalletId ?? t.toCardId)!,
        name: (j.toName ?? j.toWalletName ?? j.toCardName)!,
        // A card destination borrows the bank of the card's own product, but its digits
        // are the card's own printed last4.
        bankName: (toType === 'card' ? j.toCardBankName : j.toBankName) ?? null,
        last4: (toType === 'card' ? j.toCardOwnLast4 : j.toLast4) ?? null,
      },
      sentAmount: fromCents(t.sentAmountCents + fx),
      sentCurrency: t.sentCurrency,
      receivedAmount: fromCents(t.receivedAmountCents),
      receivedCurrency: t.receivedCurrency,
      fee: t.feeCents === null ? null : fromCents(t.feeCents),
      fxDifference: fx === 0 ? null : fromCents(fx),
      note: t.note,
      // Undo is offered only for a transfer that absorbed a movement (S5).
      converted: t.convertedFrom !== null,
      // The other origin: a transfer the inbox booked, whose rows go back to waiting when it is undone.
      // One recorded by hand that a charge joined is not: it is deleted, and the charge goes back (#242).
      fromInbox: fromInboxIds.has(t.id) && isBookedByInbox(t.bankLines),
      /**
       * The bank charges behind it, and where they go if it is deleted or undone: back to the `inbox`, or
       * `lost` because their bank is no longer connected. One recorded elsewhere is in neither.
       */
      bankCharges: charges.get(t.id) ?? { inbox: 0, lost: 0 },
      recurringTransferId: t.recurringTransferId,
      /** The due date that waits again if this transfer is deleted or undone; null when none does. */
      reopensDueOn: reopenedDueDate(j.schedule, t.paidDueOn),
      sentAt: t.sentAt.toISOString(),
      receivedAt: t.receivedAt?.toISOString() ?? null,
    };
  });
  return { items, nextCursor };
}

/** The rows of one page alone, for the callers that show a fixed number of them. */
export async function listTransfers(...args: Parameters<typeof listTransfersPage>) {
  const { items } = await listTransfersPage(...args);
  return items;
}
