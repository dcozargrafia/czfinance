import { and, asc, eq, gt, or, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { fromCents } from '../../shared/money';
import { bank, bankAccount, card, product } from '../accounts/account.schema';
import { resolveSource, type SourceRef } from '../accounts/source';
import { bankAccountLink } from '../bank-sync/bank-account-link.schema';
import { computeBalancesAt, type Balances } from '../balances/compute-balances';
import { getLedger } from '../balances/get-balances';
import { recurringExpense } from '../recurring-expenses/recurring-expense.schema';
import { recurringTransfer } from '../recurring-transfers/recurring-transfer.schema';
import { transaction } from '../transactions/transaction.schema';
import { transfer } from '../transfers/transfer.schema';
import { closingScope, fingerprint, hasHistory } from './source-scope';

type Named = { id: string; name: string };

/** One thing the user has to settle before closing. Every one is returned at once. */
export type CloseBlocker =
  | { reason: 'balance'; amount: number; currency: string }
  /** One per card and currency: closing an account closes its cards too. */
  | { reason: 'debt'; card: Named; amount: number; currency: string }
  | { reason: 'in_transit'; count: number }
  /** Dated later than now: it would move money on a closed account. */
  | { reason: 'future'; count: number }
  | { reason: 'recurring'; names: string[] }
  | { reason: 'pockets'; pockets: Named[] }
  | { reason: 'bank_link' };

function moneyBlockers(balances: Balances, ref: SourceRef, cardIds: Set<string>): CloseBlocker[] {
  const own = balances.accounts.find((account) => account.ref.type === ref.type && account.ref.id === ref.id);
  const balance: CloseBlocker[] =
    own && own.balanceCents !== 0
      ? [{ reason: 'balance', amount: fromCents(own.balanceCents), currency: own.currency }]
      : [];
  const debts = balances.creditCards
    .filter(({ ref: { id } }) => cardIds.has(id))
    .flatMap(({ ref: { id }, name, debts }) =>
      debts.map((debt): CloseBlocker => ({
        reason: 'debt',
        card: { id, name },
        amount: fromCents(debt.amountCents),
        currency: debt.currency,
      })),
    );
  return [...balance, ...debts];
}

/**
 * What closing or deleting a source would do now: every reason it cannot close, the cards that would
 * close with it, and whether it can be deleted instead. `seen` is what `closeSource` compares in its write.
 */
export async function readClosingState(db: Db, userId: string, ref: SourceRef, now = new Date()) {
  const source = await resolveSource(db, userId, ref);
  // Read before everything else: whatever changes after it makes the closing write refuse.
  const { seen } = (await db.get<{ seen: string }>(sql`select ${fingerprint(userId, ref)} as seen`))!;
  const scope = closingScope(userId, ref);
  const isAccount = ref.type === 'product';
  // A debit card has no money of its own: what waits on it belongs to its account.
  const holdsMoney = source.cardKind !== 'debit';
  const [ledger, [expenses, transfers, waiting, pockets, links, cards, [facts], siblings]] = await Promise.all([
    getLedger(db, userId),
    db.batch([
      db
        .select({ name: recurringExpense.name })
        .from(recurringExpense)
        .where(scope.recurringExpenses)
        .orderBy(asc(recurringExpense.name)),
      db
        .select({ name: recurringTransfer.name })
        .from(recurringTransfer)
        .where(scope.recurringTransfers)
        .orderBy(asc(recurringTransfer.name)),
      db
        .select({
          inTransit: sql<number>`count(*) filter (where ${transfer.receivedAt} is null)`.mapWith(Number),
          future:
            sql<number>`count(*) filter (where ${or(gt(transfer.sentAt, now), gt(transfer.receivedAt, now))})`.mapWith(
              Number,
            ),
          movements:
            sql<number>`(select count(*) from ${transaction} where ${and(scope.transactions, gt(transaction.occurredAt, now))})`.mapWith(
              Number,
            ),
        })
        .from(transfer)
        .where(scope.transfers),
      db
        .select({ id: product.id, name: product.name })
        .from(product)
        .where(scope.openPockets)
        .orderBy(asc(product.createdAt)),
      db.select({ id: bankAccountLink.id }).from(bankAccountLink).where(scope.links),
      db
        .select({ id: card.id, name: card.name, closedAt: card.closedAt })
        .from(card)
        .where(and(eq(card.userId, userId), isAccount ? eq(card.productId, ref.id) : sql`false`))
        .orderBy(asc(card.createdAt)),
      db.select({ history: sql<number>`${hasHistory(userId, ref)}`.mapWith(Boolean) }).from(sql`(select 1)`),
      // Every account of the same bank, to say when deleting this one leaves its bank empty.
      db
        .select({
          id: product.id,
          name: product.name,
          parentId: product.parentProductId,
          // Aliased: a D1 batch returns rows by column name, and `bank.name` would land on `product.name`.
          bankName: sql<string>`${bank.name}`.as('bank_name'),
        })
        .from(bankAccount)
        .innerJoin(bank, eq(bank.id, bankAccount.bankId))
        .leftJoin(product, eq(product.bankAccountId, bankAccount.id))
        .where(and(eq(bankAccount.userId, userId), eq(bankAccount.bankId, isAccount ? (source.bankId ?? '') : ''))),
    ]),
  ]);
  const openCards = cards.filter((row) => !row.closedAt).map(({ id, name }) => ({ id, name }));
  const cardIds = new Set(ref.type === 'card' ? [ref.id] : openCards.map(({ id }) => id));
  const { inTransit, future, movements } = waiting[0]!;
  const recurring = [...expenses, ...transfers].map(({ name }) => name);
  const later = future + movements;
  const blockers: CloseBlocker[] = source.closedAt
    ? []
    : [
        ...moneyBlockers(computeBalancesAt({ ...ledger, at: now }), ref, cardIds),
        ...(holdsMoney && inTransit ? [{ reason: 'in_transit' as const, count: inTransit }] : []),
        ...(holdsMoney && later ? [{ reason: 'future' as const, count: later }] : []),
        ...(recurring.length ? [{ reason: 'recurring' as const, names: recurring }] : []),
        ...(pockets.length ? [{ reason: 'pockets' as const, pockets }] : []),
        ...(links.length ? [{ reason: 'bank_link' as const }] : []),
      ];
  // Cards and pockets in any state: deleting an account never takes them with it.
  const children = [
    ...cards.map(({ id, name }) => ({ id, name })),
    ...siblings.flatMap(({ id, name, parentId }) => (id && name && parentId === ref.id ? [{ id, name }] : [])),
  ];
  const history = facts!.history;
  const lastOfBank = isAccount && siblings.length === 1;
  return {
    seen,
    view: {
      closedAt: source.closedAt?.toISOString() ?? null,
      blockers,
      closesCards: openCards,
      hasHistory: history,
      children,
      deletable: !history && children.length === 0,
      /** The bank that would be left empty, and goes with its last account. */
      emptiesBank: lastOfBank ? siblings[0]!.bankName : null,
    },
  };
}

export const getClosingState = async (db: Db, userId: string, ref: SourceRef) =>
  (await readClosingState(db, userId, ref)).view;
