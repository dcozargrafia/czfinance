import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { category } from '../categories/category.schema';
import { systemCategoryId } from '../categories/system-categories';
import { importTransactions } from '../transactions/import-transactions';
import { transaction } from '../transactions/transaction.schema';
import { absorbedLegs } from './absorbed-leg';
import { bankAccountLink } from './bank-account-link.schema';
import { bankConnection } from './bank-connection.schema';
import { bankSyncRow } from './bank-sync-row.schema';
import { suggestCategories } from './suggest-category';
import { suggestPairs } from './suggest-pairs';

export type InboxRowView = {
  id: string;
  type: 'income' | 'expense';
  amountCents: number;
  currency: string;
  bookedOn: string;
  title: string | null;
  description: string | null;
  /** Already recorded on the account: accepting it books nothing and leaves the row pending. */
  duplicate: boolean;
  /** Nothing says it is the same movement, so accepting it books it. */
  possibleDuplicate: boolean;
  /** The other half of the transfer this row may be, when the suggestion rule finds one (S6). */
  pairRowId: string | null;
  /**
   * The transfer this row completes, when its other leg was booked from an earlier sync (S3): the
   * transfer it belongs to, and the bank of the account its other leg came from.
   */
  absorbedInto: { transferId: string; bank: string } | null;
  /**
   * The category the user gave earlier bank movements of the same counterparty, to preselect.
   * Null when there is none, or when the row is a transfer leg, which carries no category (D3).
   */
  suggestedCategoryId: string | null;
  /**
   * The title the user gave earlier movements of the same counterparty, to propose instead of the
   * bank text. Null when nothing was learned, when the row is a transfer leg, or when its account is
   * not mapped so it books nowhere.
   */
  suggestedTitle: string | null;
  /**
   * The contact the user gave earlier movements of the same counterparty, to preselect. Null when
   * there is none, when the row is a transfer leg, or when its account is not mapped so it books
   * nowhere.
   */
  suggestedCounterpartyId: string | null;
};

export type InboxGroupView = {
  linkId: string;
  bank: string;
  /** The bank's own name for the account, when it sent one. */
  displayName: string | null;
  ibanLast4: string | null;
  /** Null means the account is not mapped, so its rows have nowhere to be booked. */
  productId: string | null;
  currency: string;
  rows: InboxRowView[];
};

export type InboxPairView = {
  expenseRowId: string;
  incomeRowId: string;
  amountCents: number;
  currency: string;
  from: { bank: string; ibanLast4: string | null };
  to: { bank: string; ibanLast4: string | null };
};

export type InboxView = { pending: number; groups: InboxGroupView[]; pairs: InboxPairView[] };

type PendingRow = {
  id: string;
  type: 'income' | 'expense';
  amountCents: number;
  bookedOn: string;
  title: string | null;
  description: string | null;
  externalId: string;
  linkId: string;
  bank: string;
  displayName: string | null;
  ibanLast4: string | null;
  productId: string | null;
  currency: string;
};

/** Every pending row of the user, with the account it came from: one statement. */
function pendingRows(db: Db, userId: string) {
  return db
    .select({
      id: bankSyncRow.id,
      type: bankSyncRow.type,
      amountCents: bankSyncRow.amountCents,
      bookedOn: bankSyncRow.bookedOn,
      title: bankSyncRow.title,
      description: bankSyncRow.description,
      externalId: bankSyncRow.externalId,
      linkId: bankAccountLink.id,
      bank: bankConnection.aspspName,
      displayName: bankAccountLink.displayName,
      ibanLast4: bankAccountLink.ibanLast4,
      productId: bankAccountLink.productId,
      currency: bankAccountLink.currency,
    })
    .from(bankSyncRow)
    .innerJoin(
      bankAccountLink,
      and(eq(bankAccountLink.id, bankSyncRow.linkId), eq(bankAccountLink.userId, bankSyncRow.userId)),
    )
    .innerJoin(
      bankConnection,
      and(eq(bankConnection.id, bankAccountLink.connectionId), eq(bankConnection.userId, bankAccountLink.userId)),
    )
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending')))
    .orderBy(bankConnection.aspspName, bankAccountLink.ibanLast4, bankSyncRow.bookedOn, bankSyncRow.id);
}

/** One entry per account, in the order the query returned them. */
function groupsOf(rows: PendingRow[]): { view: InboxGroupView; rows: PendingRow[] }[] {
  const groups = new Map<string, { view: InboxGroupView; rows: PendingRow[] }>();
  for (const row of rows) {
    let group = groups.get(row.linkId);
    if (!group) {
      group = {
        view: {
          linkId: row.linkId,
          bank: row.bank,
          displayName: row.displayName,
          ibanLast4: row.ibanLast4,
          productId: row.productId,
          currency: row.currency,
          rows: [],
        },
        rows: [],
      };
      groups.set(row.linkId, group);
    }
    group.rows.push(row);
    group.view.rows.push({
      id: row.id,
      type: row.type,
      amountCents: row.amountCents,
      currency: row.currency,
      bookedOn: row.bookedOn,
      title: row.title,
      description: row.description,
      duplicate: false,
      possibleDuplicate: false,
      pairRowId: null,
      absorbedInto: null,
      suggestedCategoryId: null,
      suggestedTitle: null,
      suggestedCounterpartyId: null,
    });
  }
  return [...groups.values()];
}

/**
 * Every bank row the user accepted, with the category its movement carries today, so a later
 * recategorization is what the suggestion learns: one statement.
 */
function learnedMovements(db: Db, userId: string) {
  return db
    .select({
      type: bankSyncRow.type,
      title: bankSyncRow.title,
      description: bankSyncRow.description,
      bookedOn: bankSyncRow.bookedOn,
      categoryId: category.id,
      categoryKind: category.kind,
      system: sql<boolean>`${category.systemKey} is not null`.mapWith(Boolean),
    })
    .from(bankSyncRow)
    .innerJoin(transaction, and(eq(transaction.id, bankSyncRow.transactionId), eq(transaction.userId, userId)))
    .innerJoin(category, and(eq(category.id, transaction.categoryId), eq(category.userId, userId)))
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'accepted')));
}

/** The suggested pairs, with the accounts a transfer would run between. */
function pairsOf(rows: PendingRow[]): InboxPairView[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return suggestPairs(rows).map((pair) => {
    const expense = byId.get(pair.expenseRowId)!;
    const income = byId.get(pair.incomeRowId)!;
    return {
      ...pair,
      amountCents: expense.amountCents,
      currency: expense.currency,
      from: { bank: expense.bank, ibanLast4: expense.ibanLast4 },
      to: { bank: income.bank, ibanLast4: income.ibanLast4 },
    };
  });
}

/**
 * What waits in the review inbox (S5, S12): the pending rows of every account, grouped by the
 * account they came from, the transfer suggestions, the duplicate verdict of each row, and the
 * transfer that already holds its other leg when it arrived in a later sync (S3).
 *
 * The verdicts come from the statement import's own dry run, so the inbox flags exactly what
 * accepting a row would do. Like that preview it writes no movement; it may create the system
 * "Other expenses" / "Other income" category it names, which is reference data.
 */
export async function getInbox(db: Db, userId: string, locale: Locale): Promise<InboxView> {
  const rows = await pendingRows(db, userId);
  const pairs = pairsOf(rows);
  const pairOfRow = new Map(
    pairs.flatMap((pair) => [
      [pair.expenseRowId, pair.incomeRowId],
      [pair.incomeRowId, pair.expenseRowId],
    ]),
  );
  const groups = groupsOf(rows);
  const absorbed = await absorbedLegs(db, userId);
  const suggest = suggestCategories(await learnedMovements(db, userId));
  for (const { view } of groups)
    view.rows = view.rows.map((row) => {
      const pairRowId = pairOfRow.get(row.id) ?? null;
      const absorbedInto = absorbed.get(row.id) ?? null;
      // A transfer leg is never income or expense, so it gets no category (D3).
      const transferLeg = pairRowId !== null || absorbedInto !== null;
      return { ...row, pairRowId, absorbedInto, suggestedCategoryId: transferLeg ? null : (suggest(row) ?? null) };
    });

  // Each dry run books under the system category of a row's type, creating it on first use. Resolved
  // once here, before the parallel work, so a first visit with several accounts cannot create it
  // from two of them at the same time.
  const systemCategories = new Map<'income' | 'expense', string>();
  for (const { view, rows: accountRows } of groups) {
    if (!view.productId) continue;
    for (const row of accountRows) {
      if (systemCategories.has(row.type)) continue;
      const key = row.type === 'income' ? 'other_income' : 'other_expense';
      systemCategories.set(row.type, await systemCategoryId(db, userId, key));
    }
  }

  await Promise.all(
    groups.map(async ({ view, rows: accountRows }) => {
      // An unmapped account has no product to check the duplicates of, and nowhere to book them.
      if (!view.productId) return;
      const preview = await importTransactions(db, userId, locale, {
        source: { type: 'product', id: view.productId },
        dryRun: true,
        rows: accountRows.map((row) => ({
          type: row.type,
          amount: fromCents(row.amountCents),
          occurredAt: row.bookedOn,
          title: row.title ?? undefined,
          description: row.description ?? undefined,
          externalId: row.externalId,
          categoryId: systemCategories.get(row.type),
        })),
      });
      view.rows = preview.rows.map((row, index) => {
        const current = view.rows[index]!;
        // A transfer leg carries no contact of its own.
        const transferLeg = current.pairRowId !== null || current.absorbedInto !== null;
        return {
          ...current,
          duplicate: row.duplicate,
          possibleDuplicate: row.possibleDuplicate,
          suggestedTitle: transferLeg ? null : row.suggestedTitle,
          suggestedCounterpartyId: transferLeg ? null : row.suggestedCounterpartyId,
        };
      });
    }),
  );

  return { pending: rows.length, groups: groups.map((group) => group.view), pairs };
}

/** The suggested transfer pairs alone, for a caller that wants only the suggestions. */
export async function getInboxPairs(db: Db, userId: string): Promise<InboxPairView[]> {
  return pairsOf(await pendingRows(db, userId));
}

/** How many rows wait: the count the navigation shows on every page. */
export async function countInbox(db: Db, userId: string): Promise<{ pending: number }> {
  const [row] = await db
    .select({ pending: sql<number>`count(*)` })
    .from(bankSyncRow)
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending')));
  return { pending: row?.pending ?? 0 };
}
