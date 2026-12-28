import { and, eq, gte } from 'drizzle-orm';
import type { Db } from '../../db';
import { todayIn } from '../../shared/dates';
import { fromCents } from '../../shared/money';
import { sourceRefOf } from '../accounts/source';
import { requireSettings } from '../settings/get-settings';
import { statementText } from '../transactions/suggest-key';
import { transaction } from '../transactions/transaction.schema';
import { detectSubscriptions } from './detect-subscriptions';
import { nextDueDate } from './next-due-date';
import { recurringExpense } from './recurring-expense.schema';
import { subscriptionDismissal } from './subscription-dismissal.schema';

/** Three years of history: enough for three yearly charges (issue #59). */
const HISTORY_MONTHS = 36;

/**
 * Charges that repeat monthly or yearly with the same counterparty and similar amount but belong to
 * no recurring expense. Computed per request from the last three years: no cron writes it.
 */
export async function listSubscriptionSuggestions(db: Db, userId: string, now = new Date()) {
  const settings = await requireSettings(db, userId);
  const since = new Date(now.getTime());
  since.setUTCMonth(since.getUTCMonth() - HISTORY_MONTHS);

  const charges = await db
    .select({
      id: transaction.id,
      description: transaction.description,
      title: transaction.title,
      statementTitle: transaction.statementTitle,
      amountCents: transaction.amountCents,
      currency: transaction.currency,
      occurredAt: transaction.occurredAt,
      categoryId: transaction.categoryId,
      productId: transaction.productId,
      cashWalletId: transaction.cashWalletId,
      cardId: transaction.cardId,
      recurringExpenseId: transaction.recurringExpenseId,
    })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, 'expense'),
        eq(transaction.excluded, false),
        gte(transaction.occurredAt, since),
      ),
    );
  const activeRecurring = await db
    .select({
      id: recurringExpense.id,
      name: recurringExpense.name,
      amountCents: recurringExpense.amountCents,
      currency: recurringExpense.currency,
      frequency: recurringExpense.frequency,
    })
    .from(recurringExpense)
    .where(and(eq(recurringExpense.userId, userId), eq(recurringExpense.active, true)));
  const dismissed = await db
    .select({ key: subscriptionDismissal.suggestionKey })
    .from(subscriptionDismissal)
    .where(eq(subscriptionDismissal.userId, userId));

  const today = todayIn(settings.timezone, now);
  const suggestions = detectSubscriptions({
    // Keyed and named by the statement text, so a renamed title moves no suggestion or dismissal (#131).
    charges: charges.map(({ productId, cashWalletId, cardId, occurredAt, title, statementTitle, ...charge }) => ({
      ...charge,
      title: statementText({ type: 'expense', title, statementTitle, description: charge.description }).title,
      occurredAt: occurredAt.toISOString(),
      source: sourceRefOf({ productId, cashWalletId, cardId }),
    })),
    activeRecurring,
    dismissed: dismissed.map((row) => row.key),
    now: now.toISOString(),
  });

  return suggestions.map(({ amountCents, lastChargeOn, ...suggestion }) => {
    const lastDay = todayIn(settings.timezone, new Date(lastChargeOn));
    return {
      ...suggestion,
      amountCents,
      amount: fromCents(amountCents),
      lastChargeOn: lastDay,
      // First due date the recurring expense should start on: the next charge after the last one recorded.
      startsOn: nextAfter(lastDay, today, suggestion.frequency),
    };
  });
}

/** The cadence date after the last charge that is still in the future, so nothing is charged twice. */
function nextAfter(lastDay: string, today: string, frequency: 'monthly' | 'yearly') {
  let due = nextDueDate(lastDay, lastDay, frequency);
  while (due <= today) due = nextDueDate(lastDay, due, frequency);
  return due;
}
