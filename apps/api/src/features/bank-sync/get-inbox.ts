import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { categoryName, systemCategoryId } from '../categories/system-categories';
import { requireSettings } from '../settings/get-settings';
import { importTransactions, type ImportRowView } from '../transactions/import-transactions';
import { categorySuggestion } from '../transactions/suggest-category';
import { titleSuggestion } from '../transactions/suggest-title';
import { absorbedLegs } from './absorbed-leg';
import { bankAccountLink } from './bank-account-link.schema';
import { bankConnection } from './bank-connection.schema';
import { bankSyncRow } from './bank-sync-row.schema';
import { suggestPairs } from './suggest-pairs';

export type InboxRowView = {
  id: string;
  type: 'income' | 'expense';
  amountCents: number;
  currency: string;
  bookedOn: string;
  title: string | null;
  /** The bank's whole text, when `title` cuts it. */
  statementFullText: string | null;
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
   * The category the user gave earlier movements of the same counterparty, to preselect.
   * Null when there is none, or when the row is a transfer leg, which carries no category (D3).
   */
  suggestedCategoryId: string | null;
  /**
   * The title the user gave earlier movements of the same counterparty, to propose instead of the
   * bank text. Null when nothing was learned, when the row is a transfer leg, or when its account is
   * not mapped so it books nowhere.
   */
  suggestedTitle: string | null;
  /** The recurring expenses this charge may be: one that waits, or one already recorded (#171). */
  bills: ImportRowView['bills'];
  /** The transfers this row may be a side of: one already recorded, or a card payment (#242, #244). */
  transfers: ImportRowView['transfers'];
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
  /** The transfer already recorded that both rows are, with what accepting them as it takes; null when it is a new one (#242). */
  recorded: { on: string; from: string; to: string; picks: Record<string, string> } | null;
};

export type InboxView = { pending: number; groups: InboxGroupView[]; pairs: InboxPairView[] };

type PendingRow = {
  id: string;
  type: 'income' | 'expense';
  amountCents: number;
  bookedOn: string;
  title: string | null;
  statementFullText: string | null;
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
      statementFullText: bankSyncRow.statementFullText,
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
      statementFullText: row.statementFullText,
      description: row.description,
      duplicate: false,
      possibleDuplicate: false,
      pairRowId: null,
      absorbedInto: null,
      suggestedCategoryId: null,
      suggestedTitle: null,
      bills: [],
      transfers: [],
    });
  }
  return [...groups.values()];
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
      recorded: null,
    };
  });
}

/**
 * A suggested pair against what is recorded: the transfer both rows are the two sides of, or no pair at all
 * when one of them alone is surely another transfer, or when the two could be more than one.
 */
function checkPair(pair: InboxPairView, rows: Map<string, InboxRowView>): InboxPairView[] {
  const expense = rows.get(pair.expenseRowId)!.transfers;
  const income = rows.get(pair.incomeRowId)!.transfers;
  const both = expense.flatMap((side) => {
    const other = side.transferId && income.find(({ transferId }) => transferId === side.transferId);
    return other ? [{ side, other }] : [];
  });
  if (both.length === 0) return [...expense, ...income].some(({ suggested }) => suggested) ? [] : [pair];
  const [match, ...more] = both;
  if (more.length > 0) return [];
  const { side, other } = match!;
  const picks = { [pair.expenseRowId]: side.key, [pair.incomeRowId]: other.key };
  // Each side names the source on the other one.
  return [{ ...pair, recorded: { on: side.on, from: other.other, to: side.other, picks } }];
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
  if (rows.length === 0) return { pending: 0, groups: [], pairs: [] };
  const groups = groupsOf(rows);
  const [absorbed, suggest, suggestTitle, { timezone }] = await Promise.all([
    absorbedLegs(db, userId),
    categorySuggestion(db, userId),
    titleSuggestion(db, userId),
    requireSettings(db, userId),
  ]);

  // Each dry run books under the system category of a row's type, creating it on first use. Resolved
  // once here, before the parallel work, so a first visit with several accounts cannot create it
  // from two of them at the same time.
  const systemCategories = new Map<'income' | 'expense', { id: string; name: string }>();
  for (const { view, rows: accountRows } of groups) {
    if (!view.productId) continue;
    for (const row of accountRows) {
      if (systemCategories.has(row.type)) continue;
      const key = row.type === 'income' ? 'other_income' : 'other_expense';
      systemCategories.set(row.type, {
        id: await systemCategoryId(db, userId, key),
        name: categoryName({ name: null, systemKey: key }, locale),
      });
    }
  }

  await Promise.all(
    groups.map(async ({ view, rows: accountRows }) => {
      // An unmapped account has no product to check the duplicates of, and nowhere to book them.
      if (!view.productId) return;
      const command = {
        source: { type: 'product' as const, id: view.productId },
        dryRun: true,
        rows: accountRows.map((row) => ({
          type: row.type,
          amount: fromCents(row.amountCents),
          occurredAt: row.bookedOn,
          title: row.title ?? undefined,
          description: row.description ?? undefined,
          externalId: row.externalId,
        })),
      };
      const preview = await importTransactions(db, userId, locale, command, undefined, {
        timezone,
        suggestTitle,
        systemCategories,
      });
      view.rows = preview.rows.map((row, index) => ({
        ...view.rows[index]!,
        duplicate: row.duplicate,
        possibleDuplicate: row.possibleDuplicate,
        suggestedTitle: row.suggestedTitle,
        bills: row.bills,
        transfers: row.transfers,
      }));
    }),
  );

  const byId = new Map(groups.flatMap(({ view }) => view.rows.map((row) => [row.id, row] as const)));
  const pairs = pairsOf(rows).flatMap((pair) => checkPair(pair, byId));
  const pairOfRow = new Map(
    pairs.flatMap((pair) => [
      [pair.expenseRowId, pair.incomeRowId],
      [pair.incomeRowId, pair.expenseRowId],
    ]),
  );
  for (const { view } of groups)
    view.rows = view.rows.map((row) => {
      const pairRowId = pairOfRow.get(row.id) ?? null;
      const absorbedInto = absorbed.get(row.id) ?? null;
      const linked = { ...row, pairRowId, absorbedInto };
      if (pairRowId === null && absorbedInto === null) return { ...linked, suggestedCategoryId: suggest(row) ?? null };
      // A transfer leg is never income, expense or a bill (D3), and its transfer names it. Split from its
      // card it is something else until the user says so, so nothing is preselected.
      const transfers = row.transfers.map((match) => ({ ...match, suggested: false }));
      return { ...linked, suggestedTitle: null, bills: [], transfers };
    });

  return { pending: rows.length, groups: groups.map((group) => group.view), pairs };
}

/** The suggested transfer pairs alone, for a caller that wants only the suggestions. */
export async function getInboxPairs(db: Db, userId: string, locale: Locale): Promise<InboxPairView[]> {
  return (await getInbox(db, userId, locale)).pairs;
}

/** How many rows wait: the count the navigation shows on every page. */
export async function countInbox(db: Db, userId: string): Promise<{ pending: number }> {
  const [row] = await db
    .select({ pending: sql<number>`count(*)` })
    .from(bankSyncRow)
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending')));
  return { pending: row?.pending ?? 0 };
}
