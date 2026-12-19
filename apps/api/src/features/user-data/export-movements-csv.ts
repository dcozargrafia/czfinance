import { desc, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { Db } from '../../db.ts';
import { todayIn } from '../../shared/dates.ts';
import type { Locale } from '../../shared/locale.ts';
import { fromCents } from '../../shared/money.ts';
import { card, cashWallet, product } from '../accounts/account.schema.ts';
import { category } from '../categories/category.schema.ts';
import { categoryName } from '../categories/system-categories.ts';
import { counterparty } from '../counterparties/counterparty.schema.ts';
import { userSettings } from '../settings/settings.schema.ts';
import { transaction } from '../transactions/transaction.schema.ts';
import { transfer } from '../transfers/transfer.schema.ts';
import { encodeCsv } from './csv-encode.ts';

export const MOVEMENTS_CSV_HEADER = [
  'date',
  'kind',
  'type',
  'amount',
  'currency',
  'account',
  'category',
  'counterparty',
  'description',
] as const;

const fromProduct = alias(product, 'from_product');
const fromWallet = alias(cashWallet, 'from_wallet');
const toProduct = alias(product, 'to_product');
const toWallet = alias(cashWallet, 'to_wallet');
const toCard = alias(card, 'to_card');

/** Exports every movement as spreadsheet CSV: ledger transactions plus the two legs of each transfer. */
export async function exportMovementsCsv(db: Db, userId: string, locale: Locale): Promise<string> {
  const timezoneRow = await db
    .select({ timezone: userSettings.timezone })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .get();
  const timezone = timezoneRow?.timezone ?? 'UTC';

  const transactionsQuery = db
    .select({
      id: transaction.id,
      type: transaction.type,
      amountCents: transaction.amountCents,
      currency: transaction.currency,
      occurredAt: transaction.occurredAt,
      title: transaction.title,
      description: transaction.description,
      productName: product.name,
      walletName: cashWallet.name,
      cardName: card.name,
      categoryName: category.name,
      categorySystemKey: category.systemKey,
      counterpartyName: counterparty.name,
    })
    .from(transaction)
    .leftJoin(product, eq(product.id, transaction.productId))
    .leftJoin(cashWallet, eq(cashWallet.id, transaction.cashWalletId))
    .leftJoin(card, eq(card.id, transaction.cardId))
    .innerJoin(category, eq(category.id, transaction.categoryId))
    .leftJoin(counterparty, eq(counterparty.id, transaction.counterpartyId))
    .where(eq(transaction.userId, userId))
    .orderBy(desc(transaction.occurredAt));

  const transfersQuery = db
    .select({
      id: transfer.id,
      sentAmountCents: transfer.sentAmountCents,
      sentCurrency: transfer.sentCurrency,
      receivedAmountCents: transfer.receivedAmountCents,
      receivedCurrency: transfer.receivedCurrency,
      note: transfer.note,
      sentAt: transfer.sentAt,
      receivedAt: transfer.receivedAt,
      fromProductName: fromProduct.name,
      fromWalletName: fromWallet.name,
      toProductName: toProduct.name,
      toWalletName: toWallet.name,
      toCardName: toCard.name,
    })
    .from(transfer)
    .leftJoin(fromProduct, eq(fromProduct.id, transfer.fromProductId))
    .leftJoin(fromWallet, eq(fromWallet.id, transfer.fromCashWalletId))
    .leftJoin(toProduct, eq(toProduct.id, transfer.toProductId))
    .leftJoin(toWallet, eq(toWallet.id, transfer.toCashWalletId))
    .leftJoin(toCard, eq(toCard.id, transfer.toCardId))
    .where(eq(transfer.userId, userId))
    .orderBy(desc(transfer.sentAt));

  // Read outside db.batch(): its object-to-positional mapping collapses duplicate column names.
  const transactions = await transactionsQuery;
  const transfers = await transfersQuery;

  const rows: string[][] = transactions.map((t) => [
    todayIn(timezone, t.occurredAt),
    'transaction',
    t.type,
    String(fromCents(t.amountCents)),
    t.currency,
    t.productName ?? t.walletName ?? t.cardName ?? '',
    categoryName({ name: t.categoryName, systemKey: t.categorySystemKey }, locale),
    t.counterpartyName ?? '',
    t.description ?? t.title ?? '',
  ]);

  for (const t of transfers) {
    const note = t.note ?? '';
    rows.push(
      [
        todayIn(timezone, t.sentAt),
        'transfer',
        'out',
        String(fromCents(t.sentAmountCents)),
        t.sentCurrency,
        t.fromProductName ?? t.fromWalletName ?? '',
        '',
        '',
        note,
      ],
      [
        todayIn(timezone, t.receivedAt ?? t.sentAt),
        'transfer',
        'in',
        String(fromCents(t.receivedAmountCents)),
        t.receivedCurrency,
        t.toProductName ?? t.toWalletName ?? t.toCardName ?? '',
        '',
        '',
        note,
      ],
    );
  }

  // Column 3 is the amount: numeric, so a signed value never receives the formula prefix.
  return encodeCsv(MOVEMENTS_CSV_HEADER, rows, [3]);
}
