import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { isoDate, isoDateTime, todayIn } from '../../shared/dates';
import { AppError, found } from '../../shared/errors';
import { currencyCode, fromCents, moneyAmount, toCents } from '../../shared/money';
import { openSourcesGuard } from '../accounts/open-guard';
import { resolveSource, sourceColumns, sourceRef, sourceRefOf, type ResolvedSource } from '../accounts/source';
import { category } from '../categories/category.schema';
import { loadOpenDate } from '../expected-incomes/answer-expected-income';
import { matchArrivals } from '../expected-incomes/income-match';
import {
  expectedIncomeQueries,
  isArrivalGuard,
  linkArrival,
  linkArrivalOrFail,
  toExpectedIncomes,
  toSettledIncome,
} from '../expected-incomes/settle-expected-income';
import { assertCurrencyEnabled } from '../settings/get-settings';
import { userSettings } from '../settings/settings.schema';
import type { PushEffects } from '../push/send-push';
import { countedType } from './counted-movement';
import { TRANSACTION_TYPES, transaction } from './transaction.schema';

/** The short label that names a movement in a list. */
export const TITLE_MAX = 120;
/** The long free text that holds the details. */
export const DESCRIPTION_MAX = 2000;

export const createTransactionInput = z.object({
  type: z
    .enum(TRANSACTION_TYPES)
    .describe('income adds money, expense removes it; money sent to a person is an expense.'),
  amount: moneyAmount.describe('Positive decimal amount (not cents), in the transaction currency'),
  source: sourceRef.describe('Where the money left from or arrived to; ids from list_accounts.'),
  currency: currencyCode
    .optional()
    .describe("Credit cards only: the charge currency (defaults to the card's). Other sources use their own."),
  primaryAmount: moneyAmount
    .optional()
    .describe("Required for a foreign-currency card charge: the value in the card's currency that day"),
  categoryId: z.string().min(1).describe('From list_categories; kind must match type, and be expense for a refund'),
  title: z.string().trim().max(TITLE_MAX).optional().describe('Short name of the movement, shown in the list'),
  description: z.string().trim().max(DESCRIPTION_MAX).optional().describe('Longer details about the movement'),
  installmentMonths: z
    .number()
    .int()
    .min(2)
    .max(24)
    .optional()
    .describe('Spread the expense over this many months for the budget; the movement keeps its date and amount'),
  excluded: z
    .boolean()
    .optional()
    .describe('Leave it out of income and expense reports; the balance or debt still moves'),
  refund: z
    .boolean()
    .optional()
    .describe(
      'Only for an income, when the user says it is money back from a purchase: categoryId is then the expense category it lowers, in the month it arrives, and it is not income',
    ),
  occurredAt: isoDateTime.optional().describe('ISO 8601 datetime; defaults to now'),
});

export type CreateTransactionInput = z.infer<typeof createTransactionInput>;

/** What recording a movement takes: only then can the user say which expected income it is. */
export const recordTransactionInput = createTransactionInput.extend({
  expectedIncome: z
    .object({ id: z.string().min(1), dueOn: isoDate })
    .optional()
    .describe(
      'Only for an income: the one from list_expected_incomes it is the arrival of, and its `nextOn`, when the user says so. A clear one is found without it.',
    ),
});

export async function createTransaction(
  db: Db,
  userId: string,
  input: z.infer<typeof recordTransactionInput>,
  links: { recurringExpenseId?: string } = {},
  effects?: PushEffects,
) {
  const values = await transactionValues(db, userId, input);
  if (input.expectedIncome && countedType(values) !== 'income') throw new AppError('invalid_input');
  const id = crypto.randomUUID();
  const insert = db
    .insert(transaction)
    .values({ id, userId, ...values, recurringExpenseId: links.recurringExpenseId })
    .returning();
  const guard = openSourcesGuard(db, userId, { sources: [input.source] });
  const asked =
    input.expectedIncome && (await loadOpenDate(db, userId, input.expectedIncome.id, input.expectedIncome.dueOn));
  const match = asked ?? (await expectedIncomeOf(db, userId, values));
  // One batch: the income and the date it answers are recorded together. A date the app found by itself
  // may be taken by another income meanwhile, and this one is then recorded without it.
  const [, [row], linked] = match
    ? await db
        .batch([guard, insert, asked ? linkArrivalOrFail(db, userId, id, match) : linkArrival(db, userId, id, match)])
        .catch((error: unknown) => {
          throw isArrivalGuard(error) ? new AppError('expected_income_settled', 409) : error;
        })
    : [...(await db.batch([guard, insert])), []];
  const created = { ...toTransactionView(row!), settledIncome: match && linked.length ? toSettledIncome(match) : null };
  await effects?.notify(created.type);
  if (created.type === 'expense' && !created.excluded) await effects?.checkBudgets([created.categoryId]);
  return created;
}

/** The expected income a new one is the arrival of. Money on a card is a refund or a payment, never one of them. */
async function expectedIncomeOf(db: Db, userId: string, values: Awaited<ReturnType<typeof transactionValues>>) {
  if (countedType(values) !== 'income' || values.excluded || values.cardId) return null;
  const [settings, incomes, arrivals] = await db.batch([
    db.select({ timezone: userSettings.timezone }).from(userSettings).where(eq(userSettings.userId, userId)),
    ...expectedIncomeQueries(db, userId),
  ]);
  if (!settings[0]) return null;
  const arrival = {
    day: todayIn(settings[0].timezone, values.occurredAt),
    amountCents: values.amountCents,
    currency: values.currency,
    text: [values.title, values.description].filter(Boolean).join(' '),
  };
  return matchArrivals([arrival], toExpectedIncomes(incomes, arrivals))[0]!;
}

/** Validates a movement against the user's sources and categories; the columns to write. Shared by create and update. */
export async function transactionValues(db: Db, userId: string, input: CreateTransactionInput) {
  const refund = input.refund ?? false;
  if (refund && (input.type !== 'income' || input.installmentMonths)) throw new AppError('invalid_input');
  const source = await resolveSource(db, userId, input.source);
  const currency = chargeCurrency(source, input.currency);
  const foreign = currency !== source.currency;
  if (foreign) {
    await assertCurrencyEnabled(db, userId, currency);
    if (!input.primaryAmount) throw new AppError('primary_amount_required');
  }

  const categoryRow = found(
    await db
      .select({ kind: category.kind })
      .from(category)
      .where(and(eq(category.id, input.categoryId), eq(category.userId, userId)))
      .get(),
    'category_not_found',
  );
  if (categoryRow.kind !== countedType({ type: input.type, refund })) throw new AppError('category_kind_mismatch');

  return {
    type: input.type,
    amountCents: toCents(input.amount),
    currency,
    ...sourceColumns(source.ref),
    primaryAmountCents: foreign ? toCents(input.primaryAmount!) : null,
    categoryId: input.categoryId,
    title: input.title || null,
    description: input.description || null,
    installmentMonths: input.installmentMonths ?? null,
    excluded: input.excluded ?? false,
    refund,
    occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date(),
  };
}

/** Products, cash wallets and debit cards use their own currency; credit cards may charge in another one. */
export function chargeCurrency(source: ResolvedSource, requested: string | undefined) {
  if (!requested || requested === source.currency) return source.currency;
  if (source.cardKind !== 'credit') throw new AppError('credit_card_required');
  return requested;
}

export const toTransactionView = (row: typeof transaction.$inferSelect) => ({
  id: row.id,
  type: row.type,
  amount: fromCents(row.amountCents),
  currency: row.currency,
  primaryAmount: row.primaryAmountCents === null ? null : fromCents(row.primaryAmountCents),
  source: sourceRefOf(row),
  categoryId: row.categoryId,
  title: row.title,
  description: row.description,
  installmentMonths: row.installmentMonths,
  excluded: row.excluded,
  refund: row.refund,
  occurredAt: row.occurredAt.toISOString(),
});
