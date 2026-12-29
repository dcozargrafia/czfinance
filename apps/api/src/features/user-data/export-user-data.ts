import { eq, getTableName } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { Db } from '../../db.ts';
import { AppError } from '../../shared/errors.ts';
import { bank, bankAccount, card, cashWallet, product } from '../accounts/account.schema.ts';
import { user } from '../auth/auth.schema.ts';
import { balanceAdjustment } from '../balance-adjustments/balance-adjustment.schema.ts';
import { bankAccountLink } from '../bank-sync/bank-account-link.schema.ts';
import { bankConnection } from '../bank-sync/bank-connection.schema.ts';
import { bankCredential } from '../bank-sync/bank-credential.schema.ts';
import { bankSyncRow } from '../bank-sync/bank-sync-row.schema.ts';
import { budget } from '../budgets/budget.schema.ts';
import { cardStatement } from '../card-statements/card-statement.schema.ts';
import { category } from '../categories/category.schema.ts';
import { guestOwnedTables } from '../demo/move-guest-data.ts';
import { document } from '../documents/document.schema.ts';
import { expectedIncome } from '../expected-incomes/expected-income.schema.ts';
import { pushSubscription } from '../push/push-subscription.schema.ts';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema.ts';
import { subscriptionDismissal } from '../recurring-expenses/subscription-dismissal.schema.ts';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema.ts';
import { savingsContribution, savingsGoal } from '../savings-goals/savings-goal.schema.ts';
import { userCurrency, userSettings } from '../settings/settings.schema.ts';
import { transaction } from '../transactions/transaction.schema.ts';
import { transfer } from '../transfers/transfer.schema.ts';
import { cardPaymentNotice } from '../webhooks/card-payment-notice.schema.ts';
import { webhook } from '../webhooks/webhook.schema.ts';

export const EXPORT_FORMAT = 'czfinance-export';
export const EXPORT_VERSION = 1;

/** Excluded explicit projections: no secret column is ever selected, not filtered afterwards. */
type Projection = (db: Db, userId: string) => BatchItem<'sqlite'>;

const projections: Record<string, Projection> = {
  user_settings: (db, userId) =>
    db
      .select({
        userId: userSettings.userId,
        country: userSettings.country,
        locale: userSettings.locale,
        timezone: userSettings.timezone,
        primaryCurrency: userSettings.primaryCurrency,
        reminderLeadDays: userSettings.reminderLeadDays,
        monthlySummaryFor: userSettings.monthlySummaryFor,
        onboardedAt: userSettings.onboardedAt,
      })
      .from(userSettings)
      .where(eq(userSettings.userId, userId)),
  user_currency: (db, userId) =>
    db
      .select({
        userId: userCurrency.userId,
        code: userCurrency.code,
        createdAt: userCurrency.createdAt,
      })
      .from(userCurrency)
      .where(eq(userCurrency.userId, userId)),
  category: (db, userId) =>
    db
      .select({
        id: category.id,
        userId: category.userId,
        name: category.name,
        kind: category.kind,
        systemKey: category.systemKey,
        icon: category.icon,
        color: category.color,
        createdAt: category.createdAt,
      })
      .from(category)
      .where(eq(category.userId, userId)),
  bank: (db, userId) =>
    db
      .select({
        id: bank.id,
        userId: bank.userId,
        name: bank.name,
        createdAt: bank.createdAt,
      })
      .from(bank)
      .where(eq(bank.userId, userId)),
  bank_account: (db, userId) =>
    db
      .select({
        id: bankAccount.id,
        userId: bankAccount.userId,
        bankId: bankAccount.bankId,
        name: bankAccount.name,
        last4: bankAccount.last4,
        createdAt: bankAccount.createdAt,
      })
      .from(bankAccount)
      .where(eq(bankAccount.userId, userId)),
  product: (db, userId) =>
    db
      .select({
        id: product.id,
        userId: product.userId,
        bankAccountId: product.bankAccountId,
        type: product.type,
        name: product.name,
        currency: product.currency,
        annualRateBps: product.annualRateBps,
        parentProductId: product.parentProductId,
        yieldPayout: product.yieldPayout,
        createdAt: product.createdAt,
      })
      .from(product)
      .where(eq(product.userId, userId)),
  cash_wallet: (db, userId) =>
    db
      .select({
        id: cashWallet.id,
        userId: cashWallet.userId,
        name: cashWallet.name,
        currency: cashWallet.currency,
        createdAt: cashWallet.createdAt,
      })
      .from(cashWallet)
      .where(eq(cashWallet.userId, userId)),
  card: (db, userId) =>
    db
      .select({
        id: card.id,
        userId: card.userId,
        productId: card.productId,
        kind: card.kind,
        name: card.name,
        last4: card.last4,
        creditLimitCents: card.creditLimitCents,
        statementDay: card.statementDay,
        dueDay: card.dueDay,
        brand: card.brand,
        interestRateBps: card.interestRateBps,
        interestRatePeriod: card.interestRatePeriod,
        color: card.color,
        createdAt: card.createdAt,
      })
      .from(card)
      .where(eq(card.userId, userId)),
  card_statement: (db, userId) =>
    db
      .select({
        id: cardStatement.id,
        userId: cardStatement.userId,
        cardId: cardStatement.cardId,
        closedOn: cardStatement.closedOn,
        dueOn: cardStatement.dueOn,
        paymentCents: cardStatement.paymentCents,
        createdAt: cardStatement.createdAt,
      })
      .from(cardStatement)
      .where(eq(cardStatement.userId, userId)),
  card_payment_notice: (db, userId) =>
    db
      .select({
        userId: cardPaymentNotice.userId,
        cardId: cardPaymentNotice.cardId,
        dueOn: cardPaymentNotice.dueOn,
        byWebhook: cardPaymentNotice.byWebhook,
        byPush: cardPaymentNotice.byPush,
      })
      .from(cardPaymentNotice)
      .where(eq(cardPaymentNotice.userId, userId)),
  transaction: (db, userId) =>
    db
      .select({
        id: transaction.id,
        userId: transaction.userId,
        type: transaction.type,
        amountCents: transaction.amountCents,
        currency: transaction.currency,
        productId: transaction.productId,
        cashWalletId: transaction.cashWalletId,
        cardId: transaction.cardId,
        primaryAmountCents: transaction.primaryAmountCents,
        categoryId: transaction.categoryId,
        recurringExpenseId: transaction.recurringExpenseId,
        paidDueOn: transaction.paidDueOn,
        recurringTransferId: transaction.recurringTransferId,
        transferId: transaction.transferId,
        title: transaction.title,
        statementTitle: transaction.statementTitle,
        description: transaction.description,
        installmentMonths: transaction.installmentMonths,
        excluded: transaction.excluded,
        occurredAt: transaction.occurredAt,
        externalId: transaction.externalId,
        createdAt: transaction.createdAt,
      })
      .from(transaction)
      .where(eq(transaction.userId, userId)),
  recurring_expense: (db, userId) =>
    db
      .select({
        id: recurringExpense.id,
        userId: recurringExpense.userId,
        name: recurringExpense.name,
        amountCents: recurringExpense.amountCents,
        currency: recurringExpense.currency,
        productId: recurringExpense.productId,
        cashWalletId: recurringExpense.cashWalletId,
        cardId: recurringExpense.cardId,
        categoryId: recurringExpense.categoryId,
        frequency: recurringExpense.frequency,
        startsOn: recurringExpense.startsOn,
        nextDueOn: recurringExpense.nextDueOn,
        notifiedOn: recurringExpense.notifiedOn,
        pushNotifiedOn: recurringExpense.pushNotifiedOn,
        skippedOn: recurringExpense.skippedOn,
        active: recurringExpense.active,
        createdAt: recurringExpense.createdAt,
      })
      .from(recurringExpense)
      .where(eq(recurringExpense.userId, userId)),
  recurring_transfer: (db, userId) =>
    db
      .select({
        id: recurringTransfer.id,
        userId: recurringTransfer.userId,
        name: recurringTransfer.name,
        amountCents: recurringTransfer.amountCents,
        currency: recurringTransfer.currency,
        fromProductId: recurringTransfer.fromProductId,
        fromCashWalletId: recurringTransfer.fromCashWalletId,
        toProductId: recurringTransfer.toProductId,
        toCashWalletId: recurringTransfer.toCashWalletId,
        frequency: recurringTransfer.frequency,
        startsOn: recurringTransfer.startsOn,
        nextDueOn: recurringTransfer.nextDueOn,
        notifiedOn: recurringTransfer.notifiedOn,
        pushNotifiedOn: recurringTransfer.pushNotifiedOn,
        skippedOn: recurringTransfer.skippedOn,
        active: recurringTransfer.active,
        convertedFromId: recurringTransfer.convertedFromId,
        createdAt: recurringTransfer.createdAt,
      })
      .from(recurringTransfer)
      .where(eq(recurringTransfer.userId, userId)),
  balance_adjustment: (db, userId) =>
    db
      .select({
        id: balanceAdjustment.id,
        userId: balanceAdjustment.userId,
        productId: balanceAdjustment.productId,
        cashWalletId: balanceAdjustment.cashWalletId,
        cardId: balanceAdjustment.cardId,
        currency: balanceAdjustment.currency,
        observedBalanceCents: balanceAdjustment.observedBalanceCents,
        deltaCents: balanceAdjustment.deltaCents,
        isOpening: balanceAdjustment.isOpening,
        note: balanceAdjustment.note,
        adjustedAt: balanceAdjustment.adjustedAt,
        createdAt: balanceAdjustment.createdAt,
      })
      .from(balanceAdjustment)
      .where(eq(balanceAdjustment.userId, userId)),
  transfer: (db, userId) =>
    db
      .select({
        id: transfer.id,
        userId: transfer.userId,
        fromProductId: transfer.fromProductId,
        fromCashWalletId: transfer.fromCashWalletId,
        toProductId: transfer.toProductId,
        toCashWalletId: transfer.toCashWalletId,
        toCardId: transfer.toCardId,
        sentAmountCents: transfer.sentAmountCents,
        sentCurrency: transfer.sentCurrency,
        receivedAmountCents: transfer.receivedAmountCents,
        receivedCurrency: transfer.receivedCurrency,
        feeCents: transfer.feeCents,
        costBasisCents: transfer.costBasisCents,
        note: transfer.note,
        convertedFrom: transfer.convertedFrom,
        bankChargeIds: transfer.bankChargeIds,
        recurringTransferId: transfer.recurringTransferId,
        paidDueOn: transfer.paidDueOn,
        sentAt: transfer.sentAt,
        receivedAt: transfer.receivedAt,
        createdAt: transfer.createdAt,
      })
      .from(transfer)
      .where(eq(transfer.userId, userId)),
  document: (db, userId) =>
    db
      .select({
        id: document.id,
        userId: document.userId,
        productId: document.productId,
        cashWalletId: document.cashWalletId,
        cardId: document.cardId,
        name: document.name,
        contentType: document.contentType,
        sizeBytes: document.sizeBytes,
        createdAt: document.createdAt,
      })
      .from(document)
      .where(eq(document.userId, userId)),
  bank_credential: (db, userId) =>
    db
      .select({
        userId: bankCredential.userId,
        appId: bankCredential.appId,
        createdAt: bankCredential.createdAt,
      })
      .from(bankCredential)
      .where(eq(bankCredential.userId, userId)),
  // The whole table is device credentials: only the owner column is read and no row is exported.
  push_subscription: (db, userId) =>
    db.select({ userId: pushSubscription.userId }).from(pushSubscription).where(eq(pushSubscription.userId, userId)),
  savings_goal: (db, userId) =>
    db
      .select({
        id: savingsGoal.id,
        userId: savingsGoal.userId,
        name: savingsGoal.name,
        targetCents: savingsGoal.targetCents,
        currency: savingsGoal.currency,
        targetDate: savingsGoal.targetDate,
        active: savingsGoal.active,
        celebratedAt: savingsGoal.celebratedAt,
        createdAt: savingsGoal.createdAt,
      })
      .from(savingsGoal)
      .where(eq(savingsGoal.userId, userId)),
  savings_contribution: (db, userId) =>
    db
      .select({
        id: savingsContribution.id,
        userId: savingsContribution.userId,
        goalId: savingsContribution.goalId,
        amountCents: savingsContribution.amountCents,
        contributedOn: savingsContribution.contributedOn,
        createdAt: savingsContribution.createdAt,
      })
      .from(savingsContribution)
      .where(eq(savingsContribution.userId, userId)),
  expected_income: (db, userId) =>
    db
      .select({
        id: expectedIncome.id,
        userId: expectedIncome.userId,
        name: expectedIncome.name,
        amountCents: expectedIncome.amountCents,
        currency: expectedIncome.currency,
        frequency: expectedIncome.frequency,
        nextOn: expectedIncome.nextOn,
        active: expectedIncome.active,
        createdAt: expectedIncome.createdAt,
      })
      .from(expectedIncome)
      .where(eq(expectedIncome.userId, userId)),
  subscription_dismissal: (db, userId) =>
    db
      .select({
        id: subscriptionDismissal.id,
        userId: subscriptionDismissal.userId,
        suggestionKey: subscriptionDismissal.suggestionKey,
        createdAt: subscriptionDismissal.createdAt,
      })
      .from(subscriptionDismissal)
      .where(eq(subscriptionDismissal.userId, userId)),
  webhook: (db, userId) =>
    db
      .select({
        id: webhook.id,
        userId: webhook.userId,
        url: webhook.url,
        active: webhook.active,
        createdAt: webhook.createdAt,
      })
      .from(webhook)
      .where(eq(webhook.userId, userId)),
  budget: (db, userId) =>
    db
      .select({
        id: budget.id,
        userId: budget.userId,
        categoryId: budget.categoryId,
        amountCents: budget.amountCents,
        currency: budget.currency,
        notified80For: budget.notified80For,
        notified100For: budget.notified100For,
        createdAt: budget.createdAt,
      })
      .from(budget)
      .where(eq(budget.userId, userId)),
  bank_connection: (db, userId) =>
    db
      .select({
        id: bankConnection.id,
        userId: bankConnection.userId,
        aspspName: bankConnection.aspspName,
        aspspCountry: bankConnection.aspspCountry,
        validUntil: bankConnection.validUntil,
        status: bankConnection.status,
        remindedFor: bankConnection.remindedFor,
        createdAt: bankConnection.createdAt,
      })
      .from(bankConnection)
      .where(eq(bankConnection.userId, userId)),
  bank_account_link: (db, userId) =>
    db
      .select({
        id: bankAccountLink.id,
        userId: bankAccountLink.userId,
        connectionId: bankAccountLink.connectionId,
        identificationHash: bankAccountLink.identificationHash,
        ebAccountUid: bankAccountLink.ebAccountUid,
        displayName: bankAccountLink.displayName,
        currency: bankAccountLink.currency,
        ibanLast4: bankAccountLink.ibanLast4,
        productId: bankAccountLink.productId,
        syncedThrough: bankAccountLink.syncedThrough,
      })
      .from(bankAccountLink)
      .where(eq(bankAccountLink.userId, userId)),
  bank_sync_row: (db, userId) =>
    db
      .select({
        id: bankSyncRow.id,
        userId: bankSyncRow.userId,
        linkId: bankSyncRow.linkId,
        externalId: bankSyncRow.externalId,
        type: bankSyncRow.type,
        amountCents: bankSyncRow.amountCents,
        bookedOn: bankSyncRow.bookedOn,
        title: bankSyncRow.title,
        description: bankSyncRow.description,
        status: bankSyncRow.status,
        transactionId: bankSyncRow.transactionId,
        pairRowId: bankSyncRow.pairRowId,
        transferId: bankSyncRow.transferId,
        createdAt: bankSyncRow.createdAt,
      })
      .from(bankSyncRow)
      .where(eq(bankSyncRow.userId, userId)),
};

/** Every owned table read in one D1 batch, one parameter per statement. */
export async function exportUserData(db: Db, userId: string, now = new Date()) {
  const userRow = await db
    .select({ name: user.name, email: user.email, createdAt: user.createdAt })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  if (!userRow) throw new AppError('unauthorized', 401);

  const statements = guestOwnedTables.map((table) => {
    const name = getTableName(table);
    const projection = projections[name];
    if (!projection) throw new AppError('internal', 500);
    return projection(db, userId);
  });
  const results = (await db.batch(
    statements as unknown as [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]],
  )) as unknown as unknown[][];

  const tables: Record<string, unknown[]> = {};
  guestOwnedTables.forEach((table, index) => {
    const name = getTableName(table);
    tables[name] = name === 'push_subscription' ? [] : (results[index] ?? []);
  });

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: now.toISOString(),
    user: {
      name: userRow.name,
      email: userRow.email,
      createdAt: userRow.createdAt.toISOString(),
    },
    tables,
  };
}
