import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, isoDateTime } from '../../shared/dates';
import { AppError } from '../../shared/errors';
import type { Locale } from '../../shared/locale';
import { moneyAmount, toCents } from '../../shared/money';
import { assertSourceOpen, openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceColumns, sourceRef, type SourceRef } from '../accounts/source';
import { category } from '../categories/category.schema';
import { categoryName, systemCategoryId } from '../categories/system-categories';
import { requireSettings } from '../settings/get-settings';
import type { PushEffects } from '../push/send-push';
import { matchBills } from '../recurring-expenses/bill-match';
import {
  advanceBill,
  isBillGuard,
  joinCharge,
  loadBills,
  planBills,
  toBillMatchView,
  type BillMatchView,
  type SourceBills,
} from '../recurring-expenses/bill-payments';
import { heldCharges } from './held-charges';
import { DESCRIPTION_MAX, TITLE_MAX } from './create-transaction';
import { dayOf, dayWindow, duplicateFlags, instantOfDay, type MovementFingerprint } from './duplicate.ts';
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
      }),
    )
    .min(1)
    .max(MAX_IMPORT_ROWS),
  dryRun: z.boolean().describe('True previews every row and writes nothing. Show the user the preview, then import.'),
});

export type ImportTransactionsInput = z.infer<typeof importTransactionsInput>;

/**
 * What the import writes for one row: the public row, plus the bank's movement id. Only the bank
 * sync sends it; HTTP and MCP keep `importTransactionsInput`, which drops what is not in it.
 */
export type ImportTransactionsCommand = Omit<ImportTransactionsInput, 'rows'> & {
  rows: Array<ImportTransactionsInput['rows'][number] & { externalId?: string }>;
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
};

/** `joined` counts the charges that went into an expense already recorded, so nothing new was created. */
export type ImportView = { created: number; joined: number; skipped: number; rows: ImportRowView[] };

type ParsedRow = {
  type: 'income' | 'expense';
  amount: number;
  amountCents: number;
  at: Date;
  title: string | null;
  /** The statement's own text; empty when the statement sent none. */
  statementTitle: string;
  description: string | null;
  categoryId?: string;
  externalId: string | null;
  bill?: string;
};

/**
 * Records many movements of one source from a statement. A row that is a movement already
 * recorded there is skipped. With dryRun nothing is written: the preview says which rows
 * those are, and which ones only look like one.
 *
 * A charge that may be a recurring expense says so in `bills`, and is that bill only when the row
 * picks it: it pays a due date, or joins the expense already recorded from it. Without a pick it is
 * an expense of its own (design D11).
 */
export async function importTransactions(
  db: Db,
  userId: string,
  locale: Locale,
  input: ImportTransactionsCommand,
  effects?: PushEffects,
): Promise<ImportView> {
  const [source, { timezone }] = await Promise.all([
    resolveSource(db, userId, input.source),
    requireSettings(db, userId),
  ]);
  assertSourceOpen(source);
  const rows: ParsedRow[] = input.rows.map((row) => ({
    type: row.type,
    amount: row.amount,
    amountCents: toCents(row.amount),
    at: parseOccurredAt(row.occurredAt, timezone),
    title: row.title || null,
    statementTitle: row.statementTitle ?? row.title ?? '',
    description: row.description || null,
    categoryId: row.categoryId,
    externalId: row.externalId || null,
    bill: row.bill,
  }));
  const days = rows.map((row) => dayOf(timezone, row.at));

  const [recorded, takenExternalIds, categories, sourceBills] = await Promise.all([
    existingMovements(db, userId, source.ref, rows, timezone),
    externalIdsTaken(db, userId, rows),
    categoriesOf(db, userId, locale, rows),
    loadBills(
      db,
      userId,
      source,
      timezone,
      days.reduce((first, day) => (day < first ? day : first)),
    ),
  ]);
  const existing = [...recorded, ...joinedOnCards(sourceBills, source.ref)];
  const suggestTitle = input.dryRun ? await titleSuggestion(db, userId) : undefined;
  // The inbox names every row's category and brings its own suggestion, so its dry runs skip this read.
  const suggestCategory =
    input.dryRun && rows.some((row) => !row.categoryId) ? await categorySuggestion(db, userId) : undefined;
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
    takenExternalIds,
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
  // A row the import skips pays nothing, so an accept that is retried does not fail on its bill.
  const plan = planBills(
    rows.map((row, index) => (verdicts[index]!.duplicate ? undefined : row.bill)),
    billsOfRow,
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
    bills: billsOfRow[index]!.map(toBillMatchView),
  }));
  if (input.dryRun) return { created: 0, joined: 0, skipped: 0, rows: preview };

  const billCategory = new Map(sourceBills.bills.map((bill) => [bill.id, bill.categoryId]));
  const fresh = rows.flatMap((row, index) => {
    const pick = plan.picks[index];
    if (verdicts[index]!.duplicate || pick?.movement) return [];
    // A charge that pays a bill is booked as confirming it would: its name, its category, its link.
    const booked = pick
      ? {
          title: pick.bill.name,
          categoryId: billCategory.get(pick.bill.id)!,
          recurringExpenseId: pick.bill.id,
          paidDueOn: pick.dueOn,
        }
      : { title: row.title, categoryId: categories[index]!.id, recurringExpenseId: null, paidDueOn: null };
    return [{ row, ...booked }];
  });
  const joins = rows.flatMap((row, index) => {
    const movement = plan.picks[index]?.movement;
    return movement ? [{ row, movement: sourceBills.movements.get(movement.id)! }] : [];
  });
  // D1 allows 100 bound parameters per statement, so the rows go in chunks; one batch keeps them atomic.
  if (fresh.length || joins.length) {
    const joinStatements = joins.map(({ row, movement }) => joinCharge(db, userId, movement, row, timezone));
    const inserts = chunks(fresh, ROWS_PER_STATEMENT).map((chunk) =>
      db.insert(transaction).values(
        chunk.map(({ row, title, categoryId, recurringExpenseId, paidDueOn }) => ({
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
          description: row.description,
          occurredAt: row.at,
          externalId: row.externalId,
        })),
      ),
    );
    const advances = plan.advances.map((advance) => advanceBill(db, userId, advance));
    const [, ...results] = await db
      .batch([openSourcesGuard(db, userId, { sources: [source.ref] }), ...joinStatements, ...inserts, ...advances])
      .catch((error: unknown) => {
        throw isBillGuard(error) ? new AppError('bill_changed', 409) : error;
      });
    // The expense was deleted meanwhile, so its charge went nowhere: the user has to review it again.
    // The rows that were written are duplicates by then, so trying again never doubles them.
    if (joins.some((_, index) => (results[index] as unknown[]).length === 0)) throw new AppError('bill_changed', 409);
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
    skipped: rows.length - fresh.length - joins.length,
    rows: preview,
  };
}

/**
 * The bills paid with a debit card whose charge the account's statement already brought: they stay on
 * the card, so the account's own movements miss them and importing again would record them twice.
 */
const joinedOnCards = ({ movements }: SourceBills, ref: SourceRef): MovementFingerprint[] =>
  [...movements.values()]
    .filter((movement) => ref.type === 'product' && movement.cardId !== null && movement.statementTitle !== null)
    .map((movement) => ({
      amountCents: movement.amountCents,
      occurredAt: movement.occurredAt,
      ...statementText({ type: 'expense', ...movement }),
    }));

/** A calendar date is the day it is in the user's timezone; a datetime keeps its instant. */
const parseOccurredAt = (value: string, timeZone: string) =>
  value.length === 10 ? instantOfDay(timeZone, value) : new Date(value);

/** 17 bound columns per row (the category, the bill and its due date, the statement text and the generated id included), so 5 rows keep one INSERT under D1's 100-variable limit. */
const ROWS_PER_STATEMENT = 5;

const chunks = <T>(rows: T[], size: number) =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, index) => rows.slice(index * size, (index + 1) * size));

/** One source's movements, narrowed to the calendar days the batch touches, in the user's timezone. */
async function existingMovements(
  db: Db,
  userId: string,
  ref: SourceRef,
  rows: ParsedRow[],
  timeZone: string,
): Promise<MovementFingerprint[]> {
  const window = dayWindow(
    timeZone,
    rows.map((row) => row.at),
  );

  const movements = await db
    .select({
      type: transaction.type,
      amountCents: transaction.amountCents,
      occurredAt: transaction.occurredAt,
      title: transaction.title,
      statementTitle: transaction.statementTitle,
      description: transaction.description,
    })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        ref.type === 'product'
          ? eq(transaction.productId, ref.id)
          : ref.type === 'card'
            ? eq(transaction.cardId, ref.id)
            : eq(transaction.cashWalletId, ref.id),
        gte(transaction.occurredAt, window.start),
        lt(transaction.occurredAt, window.end),
      ),
    );
  // A renamed movement is still the statement line it came from.
  return movements.map((movement) => ({
    amountCents: movement.amountCents,
    occurredAt: movement.occurredAt,
    ...statementText(movement),
  }));
}

/**
 * The bank ids of this batch that the user already has recorded, on any source and any day: a bank
 * id identifies the movement on its own, so the fingerprint day window cannot narrow it. A charge
 * inside a transfer is recorded too, although it has no movement (#191, #220).
 */
async function externalIdsTaken(db: Db, userId: string, rows: ParsedRow[]): Promise<string[]> {
  const ids = [...new Set(rows.flatMap((row) => (row.externalId ? [row.externalId] : [])))];
  if (!ids.length) return [];
  // One of D1's 100 binds is reserved for the owner.
  const [held, ...found] = await Promise.all([
    db.all<{ externalId: string }>(sql`
      select value as externalId from json_each(${JSON.stringify(ids)})
      where value in (select external_id from ${heldCharges(userId)})
    `),
    ...chunks(ids, 99).map((chunk) =>
      db
        .select({ externalId: transaction.externalId })
        .from(transaction)
        .where(and(eq(transaction.userId, userId), inArray(transaction.externalId, chunk))),
    ),
  ]);
  return [...held, ...found.flat()].flatMap((row) => (row.externalId ? [row.externalId] : []));
}

type ResolvedCategory = { id: string; name: string };

/**
 * The category each row is booked in, in row order: the one it names, else the system "Other
 * expenses" / "Other income", created on first use and translated on read.
 */
async function categoriesOf(db: Db, userId: string, locale: Locale, rows: ParsedRow[]) {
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
  const others = new Map<'income' | 'expense', ResolvedCategory>();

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
