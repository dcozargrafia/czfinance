import { and, eq, ne, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { fromCents } from '../../shared/money';
import { bank, bankAccount, card, cashWallet, product } from '../accounts/account.schema';
import { balanceAdjustment } from '../balance-adjustments/balance-adjustment.schema';
import { transaction } from '../transactions/transaction.schema';
import { transfer } from '../transfers/transfer.schema';
import { sourceKey } from '../../shared/source-key';
import type { SourceRef } from '../accounts/source';
import { computeBalancesAt, type Balances, type Ledger } from './compute-balances';
import { estimateYield } from '../accounts/product-yield';

/**
 * Every movement of a user, as the pure balance core reads it. `excludeTransferId` leaves one
 * transfer out, so an edit can read the balances it changed from, and `excludeTransactionIds` the
 * movements a transfer is about to replace.
 * shortcut: loads every movement and sums in memory; switch to SQL aggregates when a user has
 * tens of thousands of movements.
 */
export async function getLedger(
  db: Db,
  userId: string,
  excludeTransferId?: string,
  excludeTransactionIds: string[] = [],
) {
  const [products, cashWallets, cards, transactions, transfers, adjustments] = await Promise.all([
    db
      .select({
        id: product.id,
        name: product.name,
        bankName: bank.name,
        currency: product.currency,
        annualRateBps: product.annualRateBps,
        yieldPayout: product.yieldPayout,
        closedAt: product.closedAt,
        // The MCP account list used the tree's creation order, with row order breaking ties.
        bankCreatedAt: bank.createdAt,
        bankRowId: sql<number>`"bank".rowid`,
        accountCreatedAt: bankAccount.createdAt,
        accountRowId: sql<number>`"bank_account".rowid`,
        createdAt: product.createdAt,
        rowId: sql<number>`"product".rowid`,
        inAccountTree: sql<number>`${bank.userId} = ${userId} and ${bankAccount.userId} = ${userId} and ${product.parentProductId} is null`,
      })
      .from(product)
      .innerJoin(bankAccount, eq(bankAccount.id, product.bankAccountId))
      .innerJoin(bank, eq(bank.id, bankAccount.bankId))
      .where(eq(product.userId, userId)),
    db
      .select({
        id: cashWallet.id,
        name: cashWallet.name,
        currency: cashWallet.currency,
        closedAt: cashWallet.closedAt,
      })
      .from(cashWallet)
      .where(eq(cashWallet.userId, userId)),
    db
      .select({
        id: card.id,
        name: card.name,
        kind: card.kind,
        productId: card.productId,
        currency: product.currency,
        creditLimitCents: card.creditLimitCents,
        closedAt: card.closedAt,
        createdAt: card.createdAt,
        rowId: sql<number>`"card".rowid`,
      })
      .from(card)
      .innerJoin(product, eq(product.id, card.productId))
      .where(eq(card.userId, userId)),
    db
      .select({
        type: transaction.type,
        amountCents: transaction.amountCents,
        currency: transaction.currency,
        primaryAmountCents: transaction.primaryAmountCents,
        productId: transaction.productId,
        cashWalletId: transaction.cashWalletId,
        cardId: transaction.cardId,
        occurredAt: transaction.occurredAt,
      })
      .from(transaction)
      .where(
        and(
          eq(transaction.userId, userId),
          excludeTransactionIds.length ? notInArray(transaction.id, excludeTransactionIds) : undefined,
        ),
      ),
    db
      .select({
        fromProductId: transfer.fromProductId,
        fromCashWalletId: transfer.fromCashWalletId,
        toProductId: transfer.toProductId,
        toCashWalletId: transfer.toCashWalletId,
        toCardId: transfer.toCardId,
        sentAmountCents: transfer.sentAmountCents,
        sentCurrency: transfer.sentCurrency,
        receivedAmountCents: transfer.receivedAmountCents,
        receivedCurrency: transfer.receivedCurrency,
        costBasisCents: transfer.costBasisCents,
        sentAt: transfer.sentAt,
        receivedAt: transfer.receivedAt,
      })
      .from(transfer)
      .where(and(eq(transfer.userId, userId), excludeTransferId ? ne(transfer.id, excludeTransferId) : undefined)),
    db
      .select({
        id: balanceAdjustment.id,
        note: balanceAdjustment.note,
        productId: balanceAdjustment.productId,
        cashWalletId: balanceAdjustment.cashWalletId,
        cardId: balanceAdjustment.cardId,
        currency: balanceAdjustment.currency,
        observedBalanceCents: balanceAdjustment.observedBalanceCents,
        deltaCents: balanceAdjustment.deltaCents,
        isOpening: balanceAdjustment.isOpening,
        adjustedAt: balanceAdjustment.adjustedAt,
      })
      .from(balanceAdjustment)
      .where(eq(balanceAdjustment.userId, userId)),
  ]);
  const ledger = { products, cashWallets, cards, transactions, transfers, adjustments } satisfies Ledger;
  return ledger;
}

/** Every balance, card debt, and in-transit amount of a user as of `now` (in cents). */
export async function getBalances(
  db: Db,
  userId: string,
  excludeTransferId?: string,
  now = new Date(),
): Promise<Balances> {
  return computeBalancesAt({ ...(await getLedger(db, userId, excludeTransferId)), at: now });
}

/** When each closed source of a ledger was closed; an open one gets null. */
export function closedDates(ledger: Awaited<ReturnType<typeof getLedger>>) {
  const dates = new Map<string, string>();
  const keep = (type: SourceRef['type'], rows: { id: string; closedAt: Date | null }[]) => {
    for (const { id, closedAt } of rows) if (closedAt) dates.set(sourceKey({ type, id }), closedAt.toISOString());
  };
  keep('product', ledger.products);
  keep('cash_wallet', ledger.cashWallets);
  keep('card', ledger.cards);
  return (ref: SourceRef) => dates.get(sourceKey(ref)) ?? null;
}

/** The balances the web reads. A closed source stays in: its past still counts, and the web hides it where it lists. */
export async function getBalancesView(db: Db, userId: string) {
  const ledger = await getLedger(db, userId);
  const view = toBalancesView(computeBalancesAt({ ...ledger, at: new Date() }));
  const closedAt = closedDates(ledger);
  return {
    ...view,
    accounts: view.accounts.map((account) => ({ ...account, closedAt: closedAt(account.ref) })),
    creditCards: view.creditCards.map((card) => ({ ...card, closedAt: closedAt(card.ref) })),
  };
}

/** Decimal amounts for HTTP and MCP responses. */
export const toBalancesView = (balances: Balances) => ({
  accounts: balances.accounts.map(({ balanceCents, annualRateBps, ...account }) => ({
    ...account,
    balance: fromCents(balanceCents),
    annualRateBps,
    // An estimate from the rate, never part of the balance (design D1/D2).
    estimatedYield: toYieldView(estimateYield(balanceCents, annualRateBps)),
  })),
  creditCards: balances.creditCards.map(({ creditLimitCents, totalCents, availableCents, debts, ...card }) => ({
    ...card,
    creditLimit: creditLimitCents === null ? null : fromCents(creditLimitCents),
    total: fromCents(totalCents),
    available: availableCents === null ? null : fromCents(availableCents),
    debts: debts.map((d) => ({
      currency: d.currency,
      amount: fromCents(d.amountCents),
      costBasis: d.costBasisCents === null ? null : fromCents(d.costBasisCents),
    })),
  })),
  inTransit: balances.inTransit.map((t) => ({ currency: t.currency, amount: fromCents(t.amountCents) })),
});

const toYieldView = (estimate: { monthlyCents: number; dailyCents: number } | null) =>
  estimate && { monthly: fromCents(estimate.monthlyCents), daily: fromCents(estimate.dailyCents) };
