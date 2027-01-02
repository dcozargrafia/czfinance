import { and, desc, eq, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate } from '../../shared/dates';
import type { Locale } from '../../shared/locale';
import { currencyCode, fromCents } from '../../shared/money';
import { afterCursor, cutPage, pageCursor, rowIdOf } from '../../shared/page-cursor';
import { bank, bankAccount, card, cashWallet, product } from '../accounts/account.schema';
import { cardProduct } from './card-currency';
import { countedTypeSql } from './counted-movement';
import { SOURCE_TYPES, sourceRefOf } from '../accounts/source';
import { SYSTEM_CATEGORY_KEYS, category } from '../categories/category.schema';
import { categoryName } from '../categories/system-categories';
import { bankAccountLink } from '../bank-sync/bank-account-link.schema';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema';
import { reopenedDueDate } from '../recurring-expenses/next-due-date';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { requireSettings } from '../settings/get-settings';
import { dayFilter } from './day-filter';
import { searchFilter, searchPattern } from './search-filter';
import { searchTerms } from './search-terms';
import { monthShareOf, spentMonthFilter } from './spent-month';
import { TRANSACTION_TYPES, transaction } from './transaction.schema';

const utf8 = new TextEncoder();

/** The words to look for in a movement. */
export const searchQuery = z
  .string()
  .trim()
  .max(200)
  .superRefine((query, ctx) => {
    const terms = searchTerms(query);
    // Each term repeats the localized category CASE (13 binds per term across all fields).
    if (terms.length > 6) {
      ctx.addIssue({ code: 'custom', message: 'Search supports at most 6 terms' });
    }
    if (terms.some((term) => utf8.encode(searchPattern(term)).byteLength > 50)) {
      ctx.addIssue({ code: 'custom', message: 'Each search term must fit in a 50-byte LIKE pattern' });
    }
  })
  .describe('Words to look for in the title, the description and the category; every word must appear');

export const listTransactionsInput = z.object({
  type: z
    .enum(TRANSACTION_TYPES)
    .optional()
    .describe('The side a movement counts on: expense includes the refunds (`refund: true`), income leaves them out'),
  sourceType: z.enum(SOURCE_TYPES).optional().describe('Filter by source; use with sourceId'),
  sourceId: z.string().optional(),
  categoryId: z.string().optional(),
  from: isoDate.optional().describe('Inclusive start date, YYYY-MM-DD (user timezone)'),
  to: isoDate.optional().describe('Exclusive end date, YYYY-MM-DD (user timezone)'),
  q: searchQuery.optional(),
  limit: z.number().int().min(1).max(200).optional().describe('Defaults to 50'),
  cursor: pageCursor.optional(),
});

/**
 * The web's list also opens from an amount of the spending page: the movements that make it up. They
 * are not the ones dated in the month, since a spread purchase weighs on later months too, so this never
 * goes with a range of days.
 */
export const listTransactionsPageInput = listTransactionsInput
  .extend({
    // A month next to year 0 or 10000 has no four-digit year to read its days from.
    spentMonth: z
      .string()
      .regex(/^(19|20)\d{2}-(0[1-9]|1[0-2])$/)
      .optional(),
    spentCurrency: currencyCode.optional(),
  })
  .superRefine((input, ctx) => {
    const refuse = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!input.spentMonth !== !input.spentCurrency) refuse('spentMonth', 'spentMonth and spentCurrency go together');
    if (!input.spentMonth) return;
    if (input.from || input.to) refuse('spentMonth', 'spentMonth does not combine with from or to');
    if (input.type && input.type !== 'expense') refuse('type', 'Only expenses count as spent');
  });

// The bank behind a source: the product's own bank account, and the one of a card's product.
const sourceAccount = alias(bankAccount, 'source_account');
const sourceBank = alias(bank, 'source_bank');
const cardAccount = alias(bankAccount, 'card_account');
const cardBank = alias(bank, 'card_bank');

// A system category stores no name, so the search reads the name the list shows: its translation.
const searchableCategoryName = (locale: Locale) => {
  const systemNames = sql.join(
    SYSTEM_CATEGORY_KEYS.map((key) => sql`when ${key} then ${categoryName({ name: null, systemKey: key }, locale)}`),
    sql` `,
  );
  return sql`coalesce(${category.name}, case ${category.systemKey} ${systemNames} end)`;
};

/**
 * Whether the inbox row with this movement's bank id is booked as it: null when no row has that id.
 * Read through the links so each movement seeks the row's unique key. `cross join` keeps SQLite in that
 * order: left to choose, it scans every inbox row of the user for each movement of the page.
 */
const inboxRowOf = sql<number | null>`(
  select max(${bankSyncRow.transactionId} is ${transaction.id})
  from ${bankAccountLink}
  cross join ${bankSyncRow} on ${bankSyncRow.userId} = ${bankAccountLink.userId}
    and ${bankSyncRow.linkId} = ${bankAccountLink.id}
    and ${bankSyncRow.externalId} = ${transaction.externalId}
  where ${bankAccountLink.userId} = ${transaction.userId}
)`;

function bankChargeOf(externalId: string | null, inboxRow: number | null): 'inbox' | 'lost' | null {
  if (!externalId) return null;
  // The inbox rows go with the bank's connection, so an id without a row is a bank that left.
  if (inboxRow === null) return 'lost';
  return inboxRow === 1 ? 'inbox' : null;
}

/**
 * The WHERE of a movement query. The query must left-join `card` on `transaction.cardId`.
 * The days are the user's: `timeZone` turns them into instants. It defaults to UTC, the calendar's own way.
 * The search reads the category name as shown, so it needs the locale; without one only a stored name
 * matches, which is all the callers that never search need.
 */
export function transactionFilters(
  userId: string,
  input: Omit<z.infer<typeof listTransactionsInput>, 'limit' | 'cursor'>,
  timeZone = 'UTC',
  locale?: Locale,
) {
  const bySource =
    input.sourceType && input.sourceId
      ? input.sourceType === 'product'
        ? // A product's movements include its debit cards' (credit card charges are card debt).
          or(eq(transaction.productId, input.sourceId), and(eq(card.productId, input.sourceId), eq(card.kind, 'debit')))
        : eq(input.sourceType === 'card' ? transaction.cardId : transaction.cashWalletId, input.sourceId)
      : undefined;

  return and(
    eq(transaction.userId, userId),
    input.type ? eq(countedTypeSql, input.type) : undefined,
    bySource,
    input.categoryId ? eq(transaction.categoryId, input.categoryId) : undefined,
    dayFilter(transaction.occurredAt, timeZone, input.from, input.to),
    searchFilter(searchTerms(input.q ?? ''), {
      title: transaction.title,
      description: transaction.description,
      category: locale ? searchableCategoryName(locale) : category.name,
    }),
  );
}

/** One page, newest first, and the cursor of the next one: null when there are no more rows. */
export async function listTransactionsPage(
  db: Db,
  userId: string,
  locale: Locale,
  input: z.infer<typeof listTransactionsPageInput>,
) {
  const limit = input.limit ?? 50;
  const { timezone } = await requireSettings(db, userId);
  const { spentMonth, spentCurrency } = input;
  const bySpentMonth =
    spentMonth && spentCurrency
      ? await spentMonthFilter(db, userId, timezone, { month: spentMonth, currency: spentCurrency })
      : undefined;
  const rows = await db
    .select({
      transaction,
      rowId: rowIdOf(transaction),
      productName: product.name,
      walletName: cashWallet.name,
      cardName: card.name,
      categoryName: category.name,
      categorySystemKey: category.systemKey,
      cardCurrency: cardProduct.currency,
      sourceBankName: sourceBank.name,
      sourceLast4: sourceAccount.last4,
      cardBankName: cardBank.name,
      cardLast4: card.last4,
      bill: recurringExpense,
      inboxRow: inboxRowOf,
    })
    .from(transaction)
    .leftJoin(product, eq(product.id, transaction.productId))
    .leftJoin(cashWallet, eq(cashWallet.id, transaction.cashWalletId))
    .leftJoin(card, eq(card.id, transaction.cardId))
    .leftJoin(cardProduct, eq(cardProduct.id, card.productId))
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .leftJoin(sourceAccount, eq(sourceAccount.id, product.bankAccountId))
    .leftJoin(sourceBank, eq(sourceBank.id, sourceAccount.bankId))
    .leftJoin(cardAccount, eq(cardAccount.id, cardProduct.bankAccountId))
    .leftJoin(cardBank, eq(cardBank.id, cardAccount.bankId))
    .leftJoin(
      recurringExpense,
      and(eq(recurringExpense.id, transaction.recurringExpenseId), eq(recurringExpense.userId, userId)),
    )
    .where(
      and(
        transactionFilters(userId, input, timezone, locale),
        bySpentMonth,
        afterCursor(transaction.occurredAt, transaction, input.cursor),
      ),
    )
    .orderBy(desc(transaction.occurredAt), desc(rowIdOf(transaction)))
    .limit(limit + 1);

  const { page, nextCursor } = cutPage(rows, limit, (row) => ({ at: row.transaction.occurredAt, rowId: row.rowId }));
  const items = page.map(({ transaction: t, ...joined }) => ({
    id: t.id,
    type: t.type,
    amount: fromCents(t.amountCents),
    currency: t.currency,
    primaryAmount: t.primaryAmountCents === null ? null : fromCents(t.primaryAmountCents),
    // The card's own currency; the charge currency is `currency`.
    primaryCurrency: t.primaryAmountCents === null ? null : (joined.cardCurrency ?? t.currency),
    source: {
      ...sourceRefOf(t),
      name: joined.productName ?? joined.walletName ?? joined.cardName ?? '',
      // The bank the money moved in: null for a cash wallet, which has none.
      bankName: t.productId ? joined.sourceBankName : t.cardId ? joined.cardBankName : null,
      last4: t.productId ? joined.sourceLast4 : t.cardId ? joined.cardLast4 : null,
    },
    category: {
      id: t.categoryId,
      name: categoryName({ name: joined.categoryName, systemKey: joined.categorySystemKey }, locale),
      system: joined.categorySystemKey !== null,
    },
    title: t.title,
    description: t.description,
    /** The bank's whole text, when it is longer than a title; null otherwise. */
    statementFullText: t.statementFullText,
    installmentMonths: t.installmentMonths,
    /** Only in the list of a spent month: `amount` is still the whole purchase. */
    ...(spentMonth && { monthShare: monthShareOf(t, timezone, spentMonth) }),
    excluded: t.excluded,
    /** Money back: `type` is income, and it lowers the spending of its expense category. */
    refund: t.refund,
    transferId: t.transferId,
    recurringExpenseId: t.recurringExpenseId,
    /** The due date of its recurring expense that waits again if this movement is deleted; null when none does. */
    reopensDueOn: reopenedDueDate(joined.bill, t.paidDueOn),
    /**
     * Where the bank's charge goes if this movement is deleted: back to the `inbox`, or `lost` because its
     * bank is no longer connected. Null when it did not come from the inbox.
     */
    bankCharge: bankChargeOf(t.externalId, joined.inboxRow),
    occurredAt: t.occurredAt.toISOString(),
  }));
  return { items, nextCursor };
}

/** The rows of one page alone, for the callers that show a fixed number of them. */
export async function listTransactions(...args: Parameters<typeof listTransactionsPage>) {
  const { items } = await listTransactionsPage(...args);
  return items;
}

export type TransactionListItem = Awaited<ReturnType<typeof listTransactions>>[number];
