import { index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { createdAt, id } from '../../shared/schema-columns';

/** A detected subscription the user dismissed, so the suggestion never comes back (issue #59). */
export const subscriptionDismissal = sqliteTable(
  'subscription_dismissal',
  {
    id: id(),
    userId: ownerId(),
    // The suggestion key: counterparty key, currency, cadence and the amount on that day. The amount only tells
    // two plans of one merchant apart; a price change stays dismissed (answered-subscriptions.ts, #215).
    suggestionKey: text('key').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('subscription_dismissal_user_key_idx').on(t.userId, t.suggestionKey),
    index('subscription_dismissal_user_idx').on(t.userId),
  ],
);
