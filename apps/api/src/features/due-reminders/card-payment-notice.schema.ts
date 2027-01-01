import { index, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { card } from '../accounts/account.schema';
import { ownerId } from '../auth/owner';

/**
 * A card payment date already announced: having the row is the stamp. It hangs from the card and the date, not from
 * the statement: a payment is announced before its statement is recorded too, and recording it, or
 * recording the same cut again, must not announce the same date twice.
 */
export const cardPaymentNotice = sqliteTable(
  'card_payment_notice',
  {
    userId: ownerId(),
    cardId: text('card_id')
      .notNull()
      .references(() => card.id, { onDelete: 'cascade' }),
    // The payment day announced (YYYY-MM-DD, user timezone).
    dueOn: text('due_on').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.cardId, table.dueOn] }),
    index('card_payment_notice_user_idx').on(table.userId),
  ],
);
