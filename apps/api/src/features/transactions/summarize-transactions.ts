import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { fromCents } from '../../shared/money';
import type { Locale } from '../../shared/locale';
import { card } from '../accounts/account.schema';
import { cardProduct, movementCurrency } from './card-currency';
import { countedAmount, countedTypeSql } from './counted-movement';
import { category } from '../categories/category.schema';
import { requireSettings } from '../settings/get-settings';
import { listTransactionsInput, transactionFilters } from './list-transactions';
import { transaction } from './transaction.schema';

export const summarizeTransactionsInput = listTransactionsInput.omit({ limit: true, cursor: true });

/**
 * Income and expense totals per currency for the same filters as the list, summed in SQL so no
 * page limit cuts them short. A foreign card charge counts in the card's currency, like its debt,
 * and a refund lowers the expense total, which can go below zero.
 */
export async function summarizeTransactions(
  db: Db,
  userId: string,
  locale: Locale,
  input: typeof summarizeTransactionsInput._output,
) {
  const currency = movementCurrency;
  const { timezone } = await requireSettings(db, userId);
  const rows = await db
    .select({
      type: countedTypeSql,
      currency,
      cents: sql<number>`sum(${countedAmount})`,
    })
    .from(transaction)
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
    // The search matches the category name, so the summary needs it too.
    .leftJoin(category, eq(category.id, transaction.categoryId))
    .where(and(transactionFilters(userId, input, timezone, locale), eq(transaction.excluded, false)))
    .groupBy(countedTypeSql, currency);

  return rows.map((row) => ({ type: row.type, currency: row.currency, amount: fromCents(Number(row.cents)) }));
}
