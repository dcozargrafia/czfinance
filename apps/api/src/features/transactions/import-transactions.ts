import { and, eq, inArray } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, isoDateTime } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import type { Locale } from '../../shared/locale';
import { moneyAmount, toCents } from '../../shared/money';
import { assertSourceOpen, openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceColumns, sourceRef } from '../accounts/source';
import { category } from '../categories/category.schema';
import { categoryName, systemCategoryId } from '../categories/system-categories';
import {
  expectedIncomeQueries,
  linkArrival,
  toExpectedIncomes,
  type SettledIncome,
} from '../expected-incomes/settle-expected-income';
import { requireSettings } from '../settings/get-settings';
import type { PushEffects } from '../push/send-push';
import { matchBills } from '../recurring-expenses/bill-match';
import {
  advanceBill,
  billQueries,
  isBillGuard,
  joinCharge,
  planBills,
  toBillMatchView,
  toSourceBills,
  type BillMatchView,
} from '../recurring-expenses/bill-payments';
import { lineSide } from '../transfers/bank-lines';
import { cardPayment } from '../transfers/card-payment';
import {
  cardPaymentsQuery,
  joinLine,
  planTransfers,
  toCardPayments,
  toTransferLegs,
  toTransferMatchView,
  transferLegsQuery,
  unchangedGuard,
  type TransferMatchView,
} from '../transfers/transfer-legs';
import { matchTransfers } from '../transfers/transfer-match';
import { expectedArrivals, settledBy } from './expected-arrivals';
import { DESCRIPTION_MAX, TITLE_MAX } from './create-transaction';
import { dayOf, duplicateFlags, instantOfDay } from './duplicate.ts';
import { chunks, joinedOnCards, movementsQuery, takenIdsQuery, toFingerprints } from './recorded-movements';
import { categorySuggestion } from './suggest-category';
import { statementText } from './suggest-key';
import { titleSuggestion } from './suggest-title';
import { TRANSACTION_TYPES, transaction } from './transaction.schema';

export const MAX_IMPORT_ROWS = 500;

export const importTransactionsInput = z.object({
  source: sourceRef.describe('The source every row belongs to. Get ids from list_accounts.'),
  rows: z
    .array(
      z.object({
        type: z.enum(TRANSACTION_TYPES),
        amount: moneyAmount.describe('Positive decimal amount (not cents), in the source currency'),
        occurredAt: z
          .union([isoDate, isoDateTime])
          .describe('YYYY-MM-DD, or an ISO 8601 datetime when the time is known'),
        title: z.string().trim().max(TITLE_MAX).optional().describe('Short name of the movement, from the statement'),
        statementTitle: z
          .string()
          .trim()
          .max(TITLE_MAX)
          .optional()
          .describe(
            'The statement text, when title is a name given to it instead. Omit when title is the statement text.',
          ),
        description: z
          .string()
          .trim()
          .max(DESCRIPTION_MAX)
          .optional()
          .describe('Longer details, when the statement has them'),
        categoryId: z
          .string()
          .min(1)
          .optional()
          .describe('From list_categories. Omit to book as "Other expenses" or "Other income".'),
        bill: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe(
            "The key of one of the row's bills in the preview, only when the user agrees the charge is that bill. It then takes the bill's name and category.",
          ),
        transfer: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe(
            "The key of one of the row's transfers in the preview, only when the user agrees the row is that transfer. No movement is created for it. Never together with bill.",
          ),
      }),
    )
    .min(1)
    .max(MAX_IMPORT_ROWS),
  dryRun: z.boolean().describe('True previews every row and writes nothing. Show the user the preview, then import.'),
});

export type ImportTransactionsInput = z.infer<typeof importTransactionsInput>;

/**
 * What the import writes for one row: the public row, plus the bank's movement id and its whole text
 * when `statementTitle` cuts it. Only the bank sync sends them; HTTP and MCP keep `importTransactionsInput`, which drops what is not in it.
 */
export type ImportTransactionsCommand = Omit<ImportTransactionsInput, 'rows'> & {
  rows: Array<ImportTransactionsInput['rows'][number] & { externalId?: string; statementFullText?: string | null }>;
};

export type ImportRowView = {
  type: 'income' | 'expense';
  amount: number;
  occurredAt: string;
  title: string | null;
  description: string | null;
  categoryId: string;
  categoryName: string;
  /**
   * The title the user gave earlier movements of the same counterparty, to propose instead of the
   * statement text. Null when nothing was learned, and on a real import: only the dry run learns.
   */
  suggestedTitle: string | null;
  /**
   * The category the user gave earlier movements of the same counterparty, to propose instead of
   * "Other". Null when nothing was learned, when the row names its category, and on a real import.
   */
  suggestedCategoryId: string | null;
  /** The movement is already recorded: it is not imported. */
  duplicate: boolean;
  /** Nothing says it is the same movement, so it is imported and only shown as a possible one. */
  possibleDuplicate: boolean;
  /** The recurring expenses this charge may be: one that waits, or one already recorded (#171). */
  bills: BillMatchView[];
  /** The transfers this row may be a side of: one already recorded (#242), or a card payment with its other movement (#244). */
  transfers: TransferMatchView[];
};

/**
 * `joined` counts the charges that went into an expense already recorded, and `matched` the rows that are
 * a side of a transfer: neither created a movement.
 */
export type ImportView = {
  created: number;
  joined: number;
  matched: number;
  skipped: number;
  /** The expected incomes the rows were the arrival of; empty on a dry run. */
  settledIncomes: SettledIncome[];
  rows: ImportRowView[];
};

/** What a caller that imports or previews several accounts at once reads only once. */
export type ImportContext = {
  timezone: string;
  suggestTitle: Awaited<ReturnType<typeof titleSuggestion>>;
  /** The system category of each type, filled in as the accounts need them. A caller with a context learns the suggested ones itself. */
  systemCategories: Map<'income' | 'expense', ResolvedCategory>;
};

type ParsedRow = {
  type: 'income' | 'expense';
  amount: number;
  amountCents: number;
  at: Date;
  title: string | null;
  /** The statement's own text; empty when the statement sent none. */
  statementTitle: string;
  statementFullText: string | null;
  description: string | null;
  categoryId?: string;
  externalId: string | null;
  bill?: string;
  transfer?: string;
};

/**
 * Records many movements of one source from a statement. A row that is a movement already
 * recorded there is skipped. With dryRun nothing is written: the preview says which rows
 * those are, and which ones only look like one.
 *
 * A charge that may be a recurring expense says so in `bills`, and is that bill only when the row
 * picks it: it pays a due date, or joins the expense already recorded from it. Without a pick it is
 * an expense of its own (design D11). A row that may be a side of a transfer works the same with
 * `transfers`: picked, it creates no movement, because the transfer already counts that money (D3).
 */
export async function importTransactions(
  db: Db,
  userId: string,
  locale: Locale,
  input: ImportTransactionsCommand,
  effects?: PushEffects,
  context?: ImportContext,
): Promise<ImportView> {
  const [source, { timezone }] = await Promise.all([
    resolveSource(db, userId, input.source),
    context ?? requireSettings(db, userId),
  ]);
  assertSourceOpen(source);
  if (input.rows.some((row) => row.bill && row.transfer)) throw new AppError('invalid_input');
  const rows: ParsedRow[] = input.rows.map((row) => ({
    type: row.type,
    amount: row.amount,
    amountCents: toCents(row.amount),
    at: parseOccurredAt(row.occurredAt, timezone),
    title: row.title || null,
    statementTitle: row.statementTitle ?? row.title ?? '',
    statementFullText: row.statementFullText ?? null,
    description: row.description || null,
    categoryId: row.categoryId,
    externalId: row.externalId || null,
    bill: row.bill,
    transfer: row.transfer,
  }));
  const days = rows.map((row) => dayOf(timezone, row.at));
  const sorted = [...days].sort();
  const span = { first: sorted[0]!, last: sorted.at(-1)! };

  const categories = await categoriesOf(db, userId, locale, rows, context?.systemCategories);
  // One query for D1, which counts them per request: the inbox runs this once for each of its accounts.
  const [movements, takenIds, bills, linked, legs, payments, expected, arrivals] = await db.batch([
    movementsQuery(db, userId, source.ref, rows, timezone),
    takenIdsQuery(db, userId, rows),
    ...billQueries(db, userId, source, timezone, span.first),
    transferLegsQuery(db, userId, source, timezone, span),
    cardPaymentsQuery(db, userId, source, timezone, span, rows),
    ...expectedIncomeQueries(db, userId),
  ]);
  const sourceBills = toSourceBills(timezone, bills, linked);
  const transferLegs = toTransferLegs(source, timezone, legs);
  const cardPayments = toCardPayments(source, timezone, payments);
  const existing = [...toFingerprints(movements), ...joinedOnCards(sourceBills, source.ref), ...transferLegs.recorded];
  const suggestTitle = input.dryRun ? (context?.suggestTitle ?? (await titleSuggestion(db, userId))) : undefined;
  // The inbox brings its own suggestion, so its dry runs skip this read.
  const suggestCategory =
    input.dryRun && !context && rows.some((row) => !row.categoryId) ? await categorySuggestion(db, userId) : undefined;
  // Every rule that recognises a movement reads its statement text, whatever title it is booked with.
  const statements = rows.map(statementText);
  const verdicts = duplicateFlags(
    rows.map((row, index) => ({
      type: row.type,
      amountCents: row.amountCents,
      occurredAt: row.at,
      title: statements[index]!.title,
      description: row.description,
      externalId: row.externalId,
    })),
    existing,
    timezone,
    takenIds.map(({ externalId }) => externalId),
  );
  const billsOfRow = matchBills(
    rows.map((row, index) =>
      row.type === 'income' || verdicts[index]!.duplicate
        ? null
        : {
            day: days[index]!,
            amountCents: row.amountCents,
            text: [statements[index]!.title, row.description].filter(Boolean).join(' '),
          },
    ),
    sourceBills.bills,
  );
  const charges = rows.map((row, index) =>
    verdicts[index]!.duplicate ? null : { type: row.type, day: days[index]!, amountCents: row.amountCents },
  );
  const paymentsOfRow = matchTransfers(charges, cardPayments);
  const transfersOfRow = matchTransfers(charges, transferLegs.legs).map((own, index) => [
    // Money that may be a bill or a transfer is a guess either way, so neither is preselected.
    ...own.map((match) => ({ ...match, suggested: match.suggested && billsOfRow[index]!.length === 0 })),
    // A refund looks the same as a payment, so only the user says which one it is (#244).
    ...paymentsOfRow[index]!.map((match) => ({ ...match, suggested: false })),
  ]);
  const billViews = billsOfRow.map((own, index) =>
    own.map((bill) => ({ ...toBillMatchView(bill), suggested: bill.suggested && transfersOfRow[index]!.length === 0 })),
  );
  // A row the import skips pays nothing, so an accept that is retried does not fail on its bill.
  const plan = planBills(
    rows.map((row, index) => (verdicts[index]!.duplicate ? undefined : row.bill)),
    billsOfRow,
  );
  const picks = planTransfers(
    rows.map((row, index) => (verdicts[index]!.duplicate ? undefined : row.transfer)),
    transfersOfRow,
  );
  const preview = rows.map((row, index) => ({
    type: row.type,
    amount: row.amount,
    occurredAt: input.rows[index]!.occurredAt,
    title: row.title,
    description: row.description,
    categoryId: categories[index]!.id,
    categoryName: categories[index]!.name,
    suggestedTitle: suggestTitle?.(statements[index]!) ?? null,
    suggestedCategoryId: row.categoryId ? null : (suggestCategory?.(statements[index]!) ?? null),
    duplicate: verdicts[index]!.duplicate,
    possibleDuplicate: verdicts[index]!.possible,
    bills: billViews[index]!,
    transfers: transfersOfRow[index]!.map(toTransferMatchView),
  }));
  if (input.dryRun) return { created: 0, joined: 0, matched: 0, skipped: 0, settledIncomes: [], rows: preview };

  const billCategory = new Map(sourceBills.bills.map((bill) => [bill.id, bill.categoryId]));
  const fresh = rows.flatMap((row, index) => {
    const pick = plan.picks[index];
    if (verdicts[index]!.duplicate || pick?.movement || picks[index]) return [];
    // A charge that pays a bill is booked as confirming it would: its name, its category, its link.
    const booked = pick
      ? {
          title: pick.bill.name,
          categoryId: billCategory.get(pick.bill.id)!,
          recurringExpenseId: pick.bill.id,
          paidDueOn: pick.dueOn,
        }
      : { title: row.title, categoryId: categories[index]!.id, recurringExpenseId: null, paidDueOn: null };
    return [{ id: crypto.randomUUID(), row, ...booked, index }];
  });
  const awaited = expectedArrivals(
    source,
    fresh.map(({ id, row, index }) => ({ ...row, id, day: days[index]! })),
    toExpectedIncomes(expected, arrivals),
  );
  let settledIncomes: SettledIncome[] = [];
  const joins = rows.flatMap((row, index) => {
    const movement = plan.picks[index]?.movement;
    return movement ? [{ row, movement: sourceBills.movements.get(movement.id)! }] : [];
  });
  const matchStatements = rows.flatMap((row, index): BatchItem<'sqlite'>[] => {
    const leg = picks[index];
    if (!leg) return [];
    if (leg.payment) {
      const movement = { ...row, occurredAt: row.at, categoryId: categories[index]!.id };
      return cardPayment(db, userId, source, movement, leg.payment);
    }
    const line = {
      side: lineSide(row.type),
      day: days[index]!,
      amountCents: row.amountCents,
      title: statements[index]!.title,
      description: row.description,
      hasBankId: row.externalId !== null,
      booked: false,
    };
    return [joinLine(db, userId, leg.transfer.id, line, row.externalId, timezone)];
  });
  const matched = picks.filter((leg) => leg !== undefined);
  // D1 allows 100 bound parameters per statement, so the rows go in chunks; one batch keeps them atomic.
  if (fresh.length || joins.length || matched.length) {
    const joinStatements = joins.map(({ row, movement }) => joinCharge(db, userId, movement, row, timezone));
    const inserts = chunks(fresh, ROWS_PER_STATEMENT).map((chunk) =>
      db.insert(transaction).values(
        chunk.map(({ id, row, title, categoryId, recurringExpenseId, paidDueOn }) => ({
          id,
          userId,
          type: row.type,
          amountCents: row.amountCents,
          currency: source.currency,
          ...sourceColumns(source.ref),
          categoryId,
          recurringExpenseId,
          paidDueOn,
          title,
          statementTitle: row.statementTitle,
          statementFullText: row.statementFullText,
          description: row.description,
          occurredAt: row.at,
          externalId: row.externalId,
        })),
      ),
    );
    const advances = plan.advances.map((advance) => advanceBill(db, userId, advance));
    const guard = openSourcesGuard(db, userId, {
      sources: [source.ref],
      transactionIds: matched.flatMap(({ payment }) => (payment ? [payment.id] : [])),
    });
    const [, , ...results] = await db
      .batch([
        guard,
        unchangedGuard(db, userId, matched),
        ...joinStatements,
        ...inserts,
        ...advances,
        ...matchStatements,
        ...awaited.map(({ id, match }) => linkArrival(db, userId, id, match)),
      ])
      .catch((error: unknown) => {
        throw isBillGuard(error) ? new AppError('bill_changed', 409) : error;
      });
    // The expense was deleted meanwhile, so its charge went nowhere: the user has to review it again.
    // The rows that were written are duplicates by then, so trying again never doubles them.
    if (joins.some((_, index) => (results[index] as unknown[]).length === 0)) throw new AppError('bill_changed', 409);
    settledIncomes = settledBy(awaited, results);
    // A preview or all-duplicate import changes nothing, so only a real import is announced.
    await effects?.notify('import');
    // One check for the whole import, so a bulk import alerts once per budget and threshold.
    const spent = new Set([
      ...fresh.flatMap(({ row, categoryId }) => (row.type === 'expense' ? [categoryId] : [])),
      ...joins.map(({ movement }) => movement.categoryId),
    ]);
    if (spent.size) await effects?.checkBudgets([...spent]);
  }
  return {
    created: fresh.length,
    joined: joins.length,
    matched: matched.length,
    skipped: rows.length - fresh.length - joins.length - matched.length,
    settledIncomes,
    rows: preview,
  };
}

/** A calendar date is the day it is in the user's timezone; a datetime keeps its instant. */
const parseOccurredAt = (value: string, timeZone: string) =>
  value.length === 10 ? instantOfDay(timeZone, value) : new Date(value);

/** 18 bound columns per row (the category, the bill and its due date, both statement texts and the generated id included), so 5 rows keep one INSERT under D1's 100-variable limit. */
const ROWS_PER_STATEMENT = 5;

type ResolvedCategory = { id: string; name: string };

/**
 * The category each row is booked in, in row order: the one it names, else the system "Other
 * expenses" / "Other income", created on first use and translated on read.
 */
async function categoriesOf(
  db: Db,
  userId: string,
  locale: Locale,
  rows: ParsedRow[],
  others: Map<'income' | 'expense', ResolvedCategory> = new Map(),
) {
  const chosen = [...new Set(rows.flatMap((row) => (row.categoryId ? [row.categoryId] : [])))];
  // One of D1's 100 binds is reserved for the owner.
  const found = await Promise.all(
    chunks(chosen, 99).map((ids) =>
      db
        .select({ id: category.id, kind: category.kind, name: category.name, systemKey: category.systemKey })
        .from(category)
        .where(and(eq(category.userId, userId), inArray(category.id, ids))),
    ),
  );
  const byId = new Map(found.flat().map((row) => [row.id, row]));

  const resolved: ResolvedCategory[] = [];
  for (const row of rows) {
    if (row.categoryId) {
      const picked = byId.get(row.categoryId);
      if (!picked) throw new AppError('category_not_found', 404);
      if (picked.kind !== row.type) throw new AppError('category_kind_mismatch');
      resolved.push({ id: picked.id, name: categoryName(picked, locale) });
      continue;
    }
    let other = others.get(row.type);
    if (!other) {
      const key = row.type === 'income' ? 'other_income' : 'other_expense';
      other = {
        id: await systemCategoryId(db, userId, key),
        name: categoryName({ name: null, systemKey: key }, locale),
      };
      others.set(row.type, other);
    }
    resolved.push(other);
  }
  return resolved;
}
