import { isNull } from 'drizzle-orm';
import { check, index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { card, cashWallet, product } from '../accounts/account.schema';
import { cents, createdAt, exactlyOne, id, timestamp } from '../../shared/schema-columns';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';

/** Moving the user's own money between two of their sources. Never income or expense. */
export const transfer = sqliteTable(
  'transfer',
  {
    id: id(),
    userId: ownerId(),
    fromProductId: text('from_product_id').references(() => product.id, { onDelete: 'restrict' }),
    fromCashWalletId: text('from_cash_wallet_id').references(() => cashWallet.id, { onDelete: 'restrict' }),
    toProductId: text('to_product_id').references(() => product.id, { onDelete: 'restrict' }),
    toCashWalletId: text('to_cash_wallet_id').references(() => cashWallet.id, { onDelete: 'restrict' }),
    // Credit card payment.
    toCardId: text('to_card_id').references(() => card.id, { onDelete: 'restrict' }),
    // Excludes the fee and, for a foreign card payment, the FX difference: both are linked transactions
    // on the origin, so the origin loses exactly what was paid and no balance counts anything twice.
    sentAmountCents: cents('sent_amount_cents').notNull(),
    sentCurrency: text('sent_currency').notNull(),
    receivedAmountCents: cents('received_amount_cents').notNull(),
    // For a card payment: the debt currency being paid.
    receivedCurrency: text('received_currency').notNull(),
    feeCents: cents('fee_cents'),
    // Purchase-day value released when paying foreign-currency card debt (design D7).
    costBasisCents: cents('cost_basis_cents'),
    note: text('note'),
    // The movements this transfer was converted from, as JSON (converted-movements.ts validates it).
    // Converting deletes them: a movement left in the ledger would count as income or expense in every
    // aggregate that reads transactions, and D3 forbids a transfer from being either. Kept here so
    // "Undo" can put the exact rows back instead of guessing at them.
    convertedFrom: text('converted_from'),
    // The bank ids of the inbox charges booked straight as this transfer, as a JSON array. The inbox rows go
    // with the bank's connection, so this is how a reconnected bank finds the transfer of its charge (#220).
    // Never in `converted_from`: undoing a conversion restores movements from there, and these had none.
    bankChargeIds: text('bank_charge_ids'),
    // The statement lines this transfer already has, one per side, as a JSON array (bank-lines.ts): what
    // recognises them when a statement is imported again (#242). The bank's ids stay in `bank_charge_ids`,
    // and the lines of a converted movement in `converted_from`.
    bankLines: text('bank_lines'),
    // The recurring transfer whose due date this transfer settled: confirmed by hand, or recognised in the inbox (S2).
    recurringTransferId: text('recurring_transfer_id').references(() => recurringTransfer.id, { onDelete: 'set null' }),
    // The due date it settled, so deleting or undoing the transfer can put it back.
    paidDueOn: text('paid_due_on'),
    sentAt: timestamp('sent_at').notNull(),
    // Null while in transit.
    receivedAt: timestamp('received_at'),
    createdAt: createdAt(),
  },
  (table) => [
    check('transfer_one_origin', exactlyOne(table.fromProductId, table.fromCashWalletId)),
    check('transfer_one_destination', exactlyOne(table.toProductId, table.toCashWalletId, table.toCardId)),
    index('transfer_user_sent_idx').on(table.userId, table.sentAt),
    index('transfer_user_to_card_currency_received_idx').on(
      table.userId,
      table.toCardId,
      table.receivedCurrency,
      table.receivedAt,
    ),
    index('transfer_user_in_transit_sent_idx').on(table.userId, table.sentAt).where(isNull(table.receivedAt)),
  ],
);
