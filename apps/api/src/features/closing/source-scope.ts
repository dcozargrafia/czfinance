import { and, eq, or, sql, type SQL } from 'drizzle-orm';
import { card, cashWallet, product } from '../accounts/account.schema';
import type { SourceRef } from '../accounts/source';
import { balanceAdjustment } from '../balance-adjustments/balance-adjustment.schema';
import { bankAccountLink } from '../bank-sync/bank-account-link.schema';
import { cardStatement } from '../card-statements/card-statement.schema';
import { document } from '../documents/document.schema';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { transaction } from '../transactions/transaction.schema';
import { transfer } from '../transfers/transfer.schema';

const tables = { product, cash_wallet: cashWallet, card };

export const tableOf = (type: SourceRef['type']) => tables[type];

export const ownedSource = (userId: string, ref: SourceRef) => {
  const table = tableOf(ref.type);
  return and(eq(table.id, ref.id), eq(table.userId, userId));
};

/** The rows of a table with the three source columns that sit on the source itself. */
type SourceTable = typeof transaction | typeof balanceAdjustment | typeof recurringExpense | typeof document;
const isOn = (ref: SourceRef, table: SourceTable): SQL => {
  const column = { product: table.productId, cash_wallet: table.cashWalletId, card: table.cardId }[ref.type];
  return eq(column, ref.id);
};

/** The same with the cards of an account as part of it: they close with it, and a debit card spends from it. */
const isWithin = (ref: SourceRef, table: SourceTable): SQL =>
  ref.type === 'product' ? or(isOn(ref, table), inCardsOf(ref, table.cardId))! : isOn(ref, table);

const inCardsOf = (ref: SourceRef, column: SQL | typeof transfer.toCardId | SourceTable['cardId']) =>
  sql`${column} in (select ${card.id} from ${card} where ${card.productId} = ${ref.id})`;

const transferOn = (ref: SourceRef): SQL => {
  if (ref.type === 'card') return eq(transfer.toCardId, ref.id);
  return ref.type === 'product'
    ? or(eq(transfer.fromProductId, ref.id), eq(transfer.toProductId, ref.id))!
    : or(eq(transfer.fromCashWalletId, ref.id), eq(transfer.toCashWalletId, ref.id))!;
};

const recurringTransferOn = (ref: SourceRef): SQL => {
  // A card is never a side of a recurring transfer.
  if (ref.type === 'card') return sql`false`;
  return ref.type === 'product'
    ? or(eq(recurringTransfer.fromProductId, ref.id), eq(recurringTransfer.toProductId, ref.id))!
    : or(eq(recurringTransfer.fromCashWalletId, ref.id), eq(recurringTransfer.toCashWalletId, ref.id))!;
};

/** Everything that can stop a source from closing, one WHERE per table. */
export const closingScope = (userId: string, ref: SourceRef) => ({
  transactions: and(eq(transaction.userId, userId), isWithin(ref, transaction))!,
  transfers: and(
    eq(transfer.userId, userId),
    ref.type === 'product' ? or(transferOn(ref), inCardsOf(ref, transfer.toCardId)) : transferOn(ref),
  )!,
  adjustments: and(eq(balanceAdjustment.userId, userId), isWithin(ref, balanceAdjustment))!,
  recurringExpenses: and(
    eq(recurringExpense.userId, userId),
    eq(recurringExpense.active, true),
    isWithin(ref, recurringExpense),
  )!,
  recurringTransfers: and(
    eq(recurringTransfer.userId, userId),
    eq(recurringTransfer.active, true),
    recurringTransferOn(ref),
  )!,
  openPockets:
    ref.type === 'product'
      ? sql`${product.userId} = ${userId} and ${product.parentProductId} = ${ref.id} and ${product.closedAt} is null`
      : sql`false`,
  links:
    ref.type === 'product'
      ? and(eq(bankAccountLink.userId, userId), eq(bankAccountLink.productId, ref.id))!
      : sql`false`,
});

/**
 * What the closing check read, as one value the closing write compares again: a movement, a transfer or
 * a recurring item that lands, changes or goes in between gives another one, so the close writes
 * nothing. Sums and counts, never a second version of the balance rules (`balances/compute-balances.ts`).
 */
export function fingerprint(userId: string, ref: SourceRef): SQL<string> {
  const scope = closingScope(userId, ref);
  const count = (
    from: typeof product | typeof recurringExpense | typeof recurringTransfer | typeof bankAccountLink,
    where: SQL,
  ) => sql`(select count(*) from ${from} where ${where})`;
  return sql<string>`json_array(
    (select json_array(
      count(*),
      sum(case ${transaction.type} when 'income' then ${transaction.amountCents} else -${transaction.amountCents} end),
      sum(${transaction.primaryAmountCents}),
      sum(${transaction.occurredAt})
    ) from ${transaction} where ${scope.transactions}),
    (select json_array(
      count(*), sum(${transfer.sentAmountCents}), sum(${transfer.receivedAmountCents}),
      sum(${transfer.sentAt}), count(${transfer.receivedAt}), sum(${transfer.receivedAt})
    ) from ${transfer} where ${scope.transfers}),
    (select json_array(
      count(*), sum(${balanceAdjustment.observedBalanceCents}), sum(${balanceAdjustment.adjustedAt})
    ) from ${balanceAdjustment} where ${scope.adjustments}),
    ${count(recurringExpense, scope.recurringExpenses)},
    ${count(recurringTransfer, scope.recurringTransfers)},
    ${count(product, scope.openPockets)},
    ${count(bankAccountLink, scope.links)}
  )`;
}

/**
 * Whether a source has history, which only closing keeps. Its opening balance alone is not history.
 * A converted transfer counts too: it keeps the movements it replaced in JSON, where no foreign key
 * protects them, and undoing it would write them on a source that is gone.
 */
export function hasHistory(userId: string, ref: SourceRef): SQL<number> {
  const quotedId = JSON.stringify(ref.id);
  const checks = [
    sql`exists (select 1 from ${transaction} where ${transaction.userId} = ${userId} and ${isOn(ref, transaction)})`,
    sql`exists (select 1 from ${transfer} where ${transfer.userId} = ${userId} and (${transferOn(ref)} or instr(${transfer.convertedFrom}, ${quotedId}) > 0))`,
    sql`exists (select 1 from ${balanceAdjustment} where ${balanceAdjustment.userId} = ${userId} and ${isOn(ref, balanceAdjustment)} and not ${balanceAdjustment.isOpening})`,
    sql`exists (select 1 from ${recurringExpense} where ${recurringExpense.userId} = ${userId} and ${isOn(ref, recurringExpense)})`,
    sql`exists (select 1 from ${recurringTransfer} where ${recurringTransfer.userId} = ${userId} and ${recurringTransferOn(ref)})`,
    sql`exists (select 1 from ${document} where ${document.userId} = ${userId} and ${isOn(ref, document)})`,
  ];
  if (ref.type === 'card')
    checks.push(
      sql`exists (select 1 from ${cardStatement} where ${cardStatement.userId} = ${userId} and ${cardStatement.cardId} = ${ref.id})`,
    );
  if (ref.type === 'product')
    checks.push(sql`exists (select 1 from ${bankAccountLink} where ${closingScope(userId, ref).links})`);
  return sql<number>`(${sql.join(checks, sql` or `)})`;
}

/** Whether an account still has cards or pockets, open or closed: they are deleted one by one, never with it. */
export const hasChildren = (ref: SourceRef): SQL<number> =>
  ref.type === 'product'
    ? sql<number>`(exists (select 1 from ${card} where ${card.productId} = ${ref.id})
        or exists (select 1 from ${product} as child where child.parent_product_id = ${ref.id}))`
    : sql<number>`false`;
