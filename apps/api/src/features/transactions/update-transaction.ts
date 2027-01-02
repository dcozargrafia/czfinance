import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { fromCents } from '../../shared/money';
import type { PushEffects } from '../push/send-push';
import { openSourcesGuard } from '../accounts/open-guard';
import { sourceRefOf } from '../accounts/source';
import {
  createTransactionInput,
  DESCRIPTION_MAX,
  TITLE_MAX,
  toTransactionView,
  transactionValues,
} from './create-transaction';
import { mergeTransactionUpdate } from './merge-transaction-update';
import { transaction } from './transaction.schema';

export const updateTransactionInput = createTransactionInput.partial().extend({
  title: z.string().trim().max(TITLE_MAX).nullable().optional().describe('null removes the title'),
  description: z.string().trim().max(DESCRIPTION_MAX).nullable().optional().describe('null removes the description'),
  installmentMonths: z
    .number()
    .int()
    .min(2)
    .max(24)
    .nullable()
    .optional()
    .describe('null puts the expense back in one go'),
});

/** The MCP tool has no path to take the id from, so it carries it in the input. */
export const updateTransactionToolInput = updateTransactionInput.extend({ id: z.string().min(1) });

/**
 * A movement of this user that can change on its own. The fee and FX entries of a transfer belong
 * to it, so they cannot. A movement of another user is not found.
 */
export async function editableTransaction(db: Db, userId: string, id: string) {
  const row = found(
    await db
      .select()
      .from(transaction)
      .where(and(eq(transaction.id, id), eq(transaction.userId, userId)))
      .get(),
    'transaction_not_found',
  );
  if (row.transferId) throw new AppError('transaction_from_transfer', 409);
  return row;
}

type Values = Awaited<ReturnType<typeof transactionValues>>;

/** What a closed account still lets change: nothing here moves its balance (design D17). */
const labelsOf = ({ categoryId, title, description, installmentMonths, excluded, refund }: Values) => ({
  categoryId,
  title,
  description,
  installmentMonths,
  excluded,
  refund,
});

/** Whether an edit changes a balance, or the day it changed. */
const movesMoney = (before: typeof transaction.$inferSelect, after: Values) =>
  before.type !== after.type ||
  before.amountCents !== after.amountCents ||
  before.currency !== after.currency ||
  before.primaryAmountCents !== after.primaryAmountCents ||
  before.productId !== after.productId ||
  before.cashWalletId !== after.cashWalletId ||
  before.cardId !== after.cardId ||
  before.occurredAt.getTime() !== after.occurredAt.getTime();

/** Changes a movement. Balances are computed (design D1), so they follow on the next read. */
export async function updateTransaction(
  db: Db,
  userId: string,
  id: string,
  input: z.infer<typeof updateTransactionInput>,
  effects?: PushEffects,
) {
  const existing = await editableTransaction(db, userId, id);
  const merged = mergeTransactionUpdate(
    {
      type: existing.type,
      amount: fromCents(existing.amountCents),
      source: sourceRefOf(existing),
      currency: existing.currency,
      primaryAmount: existing.primaryAmountCents === null ? undefined : fromCents(existing.primaryAmountCents),
      categoryId: existing.categoryId,
      title: existing.title ?? undefined,
      description: existing.description ?? undefined,
      installmentMonths: existing.installmentMonths ?? undefined,
      excluded: existing.excluded,
      refund: existing.refund,
      occurredAt: existing.occurredAt.toISOString(),
    },
    input,
  );
  const values = await transactionValues(db, userId, merged);
  const owned = and(eq(transaction.id, id), eq(transaction.userId, userId));
  // Only what changed is written: an edit of the title never puts back an amount changed elsewhere since.
  const [row] = movesMoney(existing, values)
    ? (
        await db.batch([
          openSourcesGuard(db, userId, { sources: [merged.source], transactionIds: [id] }),
          db.update(transaction).set(values).where(owned).returning(),
        ])
      )[1]
    : await db.update(transaction).set(labelsOf(values)).where(owned).returning();
  const updated = toTransactionView(row!);
  // The category an expense ends in can have crossed a threshold; the one it left spent less. A refund is
  // the other way round: the category it lowered can spend more without it, or with a smaller one.
  const risen = [
    ...(updated.type === 'expense' && !updated.excluded ? [updated.categoryId] : []),
    ...(existing.refund && !existing.excluded ? [existing.categoryId] : []),
  ];
  if (risen.length) await effects?.checkBudgets(risen);
  return updated;
}
