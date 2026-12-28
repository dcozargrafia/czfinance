import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { cashWallet, product } from '../accounts/account.schema';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { FREQUENCIES } from '../recurring-expenses/recurring-expense.schema';
import { cents, createdAt, exactlyOne, id } from '../../shared/schema-columns';

/** Same cadence as a recurring expense: one definition of the frequencies for both. */
export const RECURRING_TRANSFER_FREQUENCIES = FREQUENCIES;

/**
 * Moving money between two of the user's own sources on a schedule. It writes nothing until the
 * user confirms a due date; a card is never an origin or a destination (S3: the statement already
 * books the card payment).
 */
export const recurringTransfer = sqliteTable(
  'recurring_transfer',
  {
    id: id(),
    userId: ownerId(),
    name: text('name').notNull(),
    amountCents: cents('amount_cents').notNull(),
    currency: text('currency').notNull(),
    fromProductId: text('from_product_id').references(() => product.id, { onDelete: 'restrict' }),
    fromCashWalletId: text('from_cash_wallet_id').references(() => cashWallet.id, { onDelete: 'restrict' }),
    toProductId: text('to_product_id').references(() => product.id, { onDelete: 'restrict' }),
    toCashWalletId: text('to_cash_wallet_id').references(() => cashWallet.id, { onDelete: 'restrict' }),
    frequency: text('frequency', { enum: RECURRING_TRANSFER_FREQUENCIES }).notNull(),
    // Calendar dates (YYYY-MM-DD) in the user's timezone.
    startsOn: text('starts_on').notNull(),
    nextDueOn: text('next_due_on').notNull(),
    // The due date that was already announced to the user's webhooks; null when it was not.
    notifiedOn: text('notified_on'),
    // The due date already pushed to the user's devices; null when it was not. Apart from the
    // webhook stamp, so opening the app (which checks webhooks) never silences the cron's push.
    pushNotifiedOn: text('push_notified_on'),
    // The last due date the user skipped, kept so that skip can be undone while nothing was settled after it.
    skippedOn: text('skipped_on'),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    // The recurring expense this row was converted from, kept so its past movements keep their history.
    convertedFromId: text('converted_from_id').references(() => recurringExpense.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (table) => [
    check('recurring_transfer_one_origin', exactlyOne(table.fromProductId, table.fromCashWalletId)),
    check('recurring_transfer_one_destination', exactlyOne(table.toProductId, table.toCashWalletId)),
    index('recurring_transfer_user_due_idx').on(table.userId, table.nextDueOn),
  ],
);
