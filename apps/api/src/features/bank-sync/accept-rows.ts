import type { SettledIncome } from '../expected-incomes/settle-expected-income';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { product } from '../accounts/account.schema';
import { category } from '../categories/category.schema';
import type { PushEffects } from '../push/send-push';
import { requireSettings } from '../settings/get-settings';
import { countedType } from '../transactions/counted-movement';
import { bookedCharges, heldCharges } from '../transactions/held-charges';
import { TITLE_MAX } from '../transactions/create-transaction';
import {
  importTransactions,
  type ImportContext,
  type ImportTransactionsCommand,
} from '../transactions/import-transactions';
import { transaction } from '../transactions/transaction.schema';
import { bankAccountLink } from './bank-account-link.schema';
import { bankSyncRow } from './bank-sync-row.schema';

/** One accept or dismiss per request: more than an import holds, and far more than a person sees. */
export const MAX_INBOX_ROWS = 500;

export const acceptRowsInput = z.object({
  rowIds: z.array(z.string().min(1)).min(1).max(MAX_INBOX_ROWS).describe('The inbox rows to book'),
  categoryIds: z
    .record(z.string().min(1), z.string().min(1))
    .optional()
    .describe('The category to book a row in, by row id; a row without one goes to "Other"'),
  titles: z
    .record(z.string().min(1), z.string().trim().min(1).max(TITLE_MAX))
    .optional()
    .describe('The title to book a row with, by row id; a row without one keeps the bank text'),
  refunds: z
    .array(z.string().min(1))
    .max(MAX_INBOX_ROWS)
    .optional()
    .describe('The rows that are money back from a purchase, by row id: incomes booked in an expense category'),
  bills: z
    .record(z.string().min(1), z.string().min(1).max(200))
    .optional()
    .describe('The recurring expense a row is, by row id: the key of one of its bills in the inbox'),
  transfers: z
    .record(z.string().min(1), z.string().min(1).max(200))
    .optional()
    .describe('The transfer a row is a side of, by row id: the key of one of its transfers in the inbox'),
});

export type AcceptRowsInput = z.infer<typeof acceptRowsInput>;

/** Why a row the caller sent was left alone. The reason is a code; the UI translates it. */
export type SkipReason = 'not_pending' | 'unmapped' | 'currency_mismatch' | 'duplicate';

export type AcceptRowsResult = {
  accepted: number;
  /** The expected incomes the rows were the arrival of. */
  settledIncomes: SettledIncome[];
  skipped: { id: string; reason: SkipReason }[];
};

type AcceptedCandidate = {
  id: string;
  type: 'income' | 'expense';
  amountCents: number;
  bookedOn: string;
  title: string | null;
  statementFullText: string | null;
  description: string | null;
  externalId: string;
  currency: string;
  productId: string | null;
  productCurrency: string | null;
};

/** D1 takes 100 bound parameters per statement: the owner, the status and the product's owner leave 90 ids. */
const ROWS_PER_STATEMENT = 90;
/** The owner takes one of D1's 100 binds. */
const IDS_PER_STATEMENT = 99;

/**
 * The category chosen for each candidate row, checked before anything is booked: every one must be
 * the user's and of the row's kind, which is expense for a refund. Another user's category gets the same answer as a missing one,
 * so the response never tells that it exists. Checked here rather than left to the import, which
 * runs per account and would have booked the first accounts before refusing a later one.
 */
async function chosenCategories(
  db: Db,
  userId: string,
  rows: AcceptedCandidate[],
  chosen: Record<string, string>,
  refunds: Set<string>,
) {
  const byRow = new Map(rows.flatMap((row) => (chosen[row.id] ? [[row.id, chosen[row.id]!] as const] : [])));
  const ids = [...new Set(byRow.values())];
  const found = new Map<string, 'income' | 'expense'>();
  for (let index = 0; index < ids.length; index += IDS_PER_STATEMENT) {
    const page = await db
      .select({ id: category.id, kind: category.kind })
      .from(category)
      .where(and(eq(category.userId, userId), inArray(category.id, ids.slice(index, index + IDS_PER_STATEMENT))));
    for (const row of page) found.set(row.id, row.kind);
  }
  for (const row of rows) {
    const categoryId = byRow.get(row.id);
    if (!categoryId) continue;
    const kind = found.get(categoryId);
    if (!kind) throw new AppError('category_not_found', 404);
    if (kind !== countedType({ type: row.type, refund: refunds.has(row.id) }))
      throw new AppError('category_kind_mismatch');
  }
  return byRow;
}

/**
 * The user's pending rows among those asked for, with the product and currency a booking needs.
 * One statement per 90 ids: a whole inbox selected at once is hundreds of rows, and a single
 * `in (…)` with all of them is past what D1 accepts.
 */
async function pendingRows(db: Db, userId: string, ids: string[]) {
  const chunks = [];
  for (let index = 0; index < ids.length; index += ROWS_PER_STATEMENT) {
    chunks.push(await pendingRowsPage(db, userId, ids.slice(index, index + ROWS_PER_STATEMENT)));
  }
  return chunks.flat();
}

function pendingRowsPage(db: Db, userId: string, ids: string[]) {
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
      currency: bankAccountLink.currency,
      productId: bankAccountLink.productId,
      productCurrency: product.currency,
    })
    .from(bankSyncRow)
    .innerJoin(
      bankAccountLink,
      and(eq(bankAccountLink.id, bankSyncRow.linkId), eq(bankAccountLink.userId, bankSyncRow.userId)),
    )
    .leftJoin(product, and(eq(product.id, bankAccountLink.productId), eq(product.userId, userId)))
    .where(and(eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending'), inArray(bankSyncRow.id, ids)));
}

/**
 * Marks the rows the import booked as accepted, each pointing at the movement its bank id became.
 * One statement, and only while the row waits and its bank id is a movement of the user's, or is inside a
 * transfer: the row of one it joined points at it (#242), and the row of a converted movement at nothing, as it
 * did when that movement was converted. A row the
 * import skipped because that movement is already in the ledger was booked by an attempt that stopped
 * before this mark, so it is accepted here and a retry converges; a row whose duplicate has no bank id
 * gets no movement, stays pending, and only the user can dismiss it.
 */
async function markAccepted(db: Db, userId: string, rowIds: string[]) {
  const marked = await db
    .update(bankSyncRow)
    .set({
      status: 'accepted',
      transactionId: sql`(
        select ${transaction.id} from ${transaction}
        where ${transaction.userId} = ${userId} and ${transaction.externalId} = ${bankSyncRow.externalId}
      )`,
      transferId: sql`(
        select min(transfer_id) from ${bookedCharges(userId)} where external_id = ${bankSyncRow.externalId}
      )`,
    })
    .where(
      and(
        eq(bankSyncRow.userId, userId),
        eq(bankSyncRow.status, 'pending'),
        sql`${bankSyncRow.id} in (select value from json_each(${JSON.stringify(rowIds)}))`,
        sql`(
          exists (
            select 1 from ${transaction}
            where ${transaction.userId} = ${userId} and ${transaction.externalId} = ${bankSyncRow.externalId}
          )
          or ${bankSyncRow.externalId} in (select external_id from ${heldCharges(userId)})
        )`,
      ),
    )
    .returning({ id: bankSyncRow.id });
  return new Set(marked.map((row) => row.id));
}

/**
 * Books the rows the user accepted (S5): each account's rows through the statement import, on the
 * product its link maps to and carrying the bank's movement id, so a second accept books nothing.
 * A row whose account is unmapped, or whose product took another currency since, is skipped with
 * the reason; a row the user already recorded by hand is skipped as a duplicate and stays pending.
 */
export async function acceptRows(
  db: Db,
  userId: string,
  locale: Locale,
  input: AcceptRowsInput,
  effects?: PushEffects,
): Promise<AcceptRowsResult> {
  const ids = [...new Set(input.rowIds)];
  const skipped = new Map<string, SkipReason>();
  // `pendingRows` splits the read itself: a whole inbox is more rows than one statement takes.
  const candidates = await pendingRows(db, userId, ids);
  const byId = new Map(candidates.map((row) => [row.id, row]));
  // The request's rows that are not the user's pending rows: another user's, or already dealt with.
  for (const id of ids) if (!byId.has(id)) skipped.set(id, 'not_pending');
  const refunds = new Set(input.refunds);
  // Refused here, like the categories: the import would refuse it too, after booking the accounts before.
  if (
    candidates.some(
      ({ id, type }) => refunds.has(id) && (type !== 'income' || input.bills?.[id] || input.transfers?.[id]),
    )
  )
    throw new AppError('invalid_input');
  const categoryOf = await chosenCategories(db, userId, candidates, input.categoryIds ?? {}, refunds);

  const byProduct = new Map<string, AcceptedCandidate[]>();
  for (const row of candidates) {
    if (!row.productId) skipped.set(row.id, 'unmapped');
    else if (row.productCurrency !== row.currency) skipped.set(row.id, 'currency_mismatch');
    else byProduct.set(row.productId, [...(byProduct.get(row.productId) ?? []), row]);
  }

  const commandOf = (productId: string, rows: AcceptedCandidate[], dryRun: boolean): ImportTransactionsCommand => ({
    source: { type: 'product', id: productId },
    dryRun,
    rows: rows.map((row) => ({
      type: row.type,
      amount: fromCents(row.amountCents),
      occurredAt: row.bookedOn,
      title: input.titles?.[row.id] ?? row.title ?? undefined,
      // The bank's text stays the movement's statement text, renamed or not (#131).
      statementTitle: row.title ?? '',
      statementFullText: row.statementFullText,
      description: row.description ?? undefined,
      externalId: row.externalId,
      categoryId: categoryOf.get(row.id),
      refund: refunds.has(row.id),
      bill: input.bills?.[row.id],
      transfer: input.transfers?.[row.id],
    })),
  });
  // A bill or a transfer that changed since the inbox was read refuses the whole accept, so with several accounts
  // every one is checked before the first is booked. One account is checked by its own import.
  const { timezone } = await requireSettings(db, userId);
  // Nobody reads these previews' suggestions.
  const context: ImportContext = { timezone, suggestTitle: () => undefined, systemCategories: new Map() };
  if (byProduct.size > 1)
    for (const [productId, rows] of byProduct)
      if (rows.some((row) => input.bills?.[row.id] ?? input.transfers?.[row.id]))
        await importTransactions(db, userId, locale, commandOf(productId, rows, true), undefined, context);

  let accepted = 0;
  const settledIncomes: SettledIncome[] = [];
  for (const [productId, rows] of byProduct) {
    const preview = await importTransactions(db, userId, locale, commandOf(productId, rows, false), effects, context);
    const booked: string[] = [];
    const duplicated: string[] = [];
    preview.rows.forEach((row, index) => {
      if (row.duplicate) duplicated.push(rows[index]!.id);
      else booked.push(rows[index]!.id);
    });
    // Marked per product, right after its import: a later failure leaves this account consistent.
    // A duplicate whose bank id is already in the ledger is marked too, so an accept that stopped
    // between the import and the mark converges on retry instead of reporting a clearance it cannot take.
    const toMark = [...booked, ...duplicated];
    const marked = toMark.length ? await markAccepted(db, userId, toMark) : new Set<string>();
    for (const id of duplicated) if (!marked.has(id)) skipped.set(id, 'duplicate');
    accepted += preview.created + preview.joined + preview.matched;
    settledIncomes.push(...preview.settledIncomes);
  }

  return {
    accepted,
    settledIncomes,
    // The caller sees its own order, and the reason of every row it sent that booked nothing.
    skipped: ids.flatMap((id) => {
      const reason = skipped.get(id);
      return reason ? [{ id, reason }] : [];
    }),
  };
}
