import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { card, cashWallet, product } from '../accounts/account.schema';
import { category } from '../categories/category.schema';
import { expectedIncome } from '../expected-incomes/expected-income.schema';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { transfer } from '../transfers/transfer.schema';
import { cents, createdAt, exactlyOne, id, timestamp } from '../../shared/schema-columns';

export const TRANSACTION_TYPES = ['income', 'expense'] as const;

export const transaction = sqliteTable(
  'transaction',
  {
    id: id(),
    userId: ownerId(),
    type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
    // Always positive; `type` carries the sign.
    amountCents: cents('amount_cents').notNull(),
    currency: text('currency').notNull(),
    // Source: exactly one is set (see accounts/source.ts).
    productId: text('product_id').references(() => product.id, { onDelete: 'restrict' }),
    cashWalletId: text('cash_wallet_id').references(() => cashWallet.id, { onDelete: 'restrict' }),
    cardId: text('card_id').references(() => card.id, { onDelete: 'restrict' }),
    // Credit-card charge in a foreign currency: its value in the card's currency on the purchase day.
    primaryAmountCents: cents('primary_amount_cents'),
    categoryId: text('category_id')
      .notNull()
      .references(() => category.id, { onDelete: 'restrict' }),
    recurringExpenseId: text('recurring_expense_id').references(() => recurringExpense.id, { onDelete: 'set null' }),
    // The expected income this movement is the arrival of; `paid_due_on` says of which date.
    expectedIncomeId: text('expected_income_id').references(() => expectedIncome.id, { onDelete: 'set null' }),
    // The due date of the recurring expense this movement paid, so deleting it can put that date back.
    // Null when it paid none, or was linked to the recurring expense afterwards.
    paidDueOn: text('paid_due_on'),
    // The recurring transfer this movement confirmed; its own row stays untouched when it goes.
    recurringTransferId: text('recurring_transfer_id').references(() => recurringTransfer.id, { onDelete: 'set null' }),
    // Fee and FX difference entries created by a transfer; deleted with it.
    transferId: text('transfer_id').references(() => transfer.id, { onDelete: 'cascade' }),
    // The short label that names the movement; the details live in `description`.
    title: text('title'),
    // What the statement called it (bank sync or import), kept when the user renames the title: the
    // duplicate check, subscriptions and learning read this. Null for a movement recorded by hand.
    statementTitle: text('statement_title'),
    // The bank's whole text when `statementTitle` cuts it, null otherwise. Two columns on purpose: that
    // one is compared, so it must stay cut as in every movement stored before; this one is only shown.
    statementFullText: text('statement_full_text'),
    description: text('description'),
    // When the user spreads the expense over several months for budgeting; null when it is paid
    // in one go.
    installmentMonths: integer('installment_months'),
    // Kept out of income and expense reports; the balance or debt still moves (design D3).
    excluded: integer('excluded', { mode: 'boolean' }).notNull().default(false),
    // Money back from a purchase: an income for the balance, less spending in its expense category for
    // the reports (`counted-movement.ts`). Only an income can be one, and it is never spread over months.
    refund: integer('refund', { mode: 'boolean' }).notNull().default(false),
    occurredAt: timestamp('occurred_at').notNull(),
    // The bank's own movement id, for the movements that came from a sync; null for the rest.
    externalId: text('external_id'),
    createdAt: createdAt(),
  },
  (table) => [
    check('transaction_one_source', exactlyOne(table.productId, table.cashWalletId, table.cardId)),
    index('transaction_user_occurred_idx').on(table.userId, table.occurredAt),
    index('transaction_transfer_user_idx').on(table.transferId, table.userId),
    index('transaction_card_user_occurred_idx').on(table.cardId, table.userId, table.occurredAt),
    index('transaction_category_user_occurred_idx').on(table.categoryId, table.userId, table.occurredAt),
    index('transaction_expected_income_idx')
      .on(table.expectedIncomeId, table.paidDueOn)
      .where(sql`${table.expectedIncomeId} is not null`),
    // One movement per bank id: a row without one is never constrained.
    uniqueIndex('transaction_user_external_idx')
      .on(table.userId, table.externalId)
      .where(sql`${table.externalId} is not null`),
  ],
);
