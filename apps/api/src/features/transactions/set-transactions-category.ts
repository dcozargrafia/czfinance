import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError, found } from '../../shared/errors';
import { category } from '../categories/category.schema';
import type { PushEffects } from '../push/send-push';
import { countedTypeSql } from './counted-movement';
import { TRANSACTION_TYPES, transaction } from './transaction.schema';

/** D1 takes 100 bound parameters per statement: the category, the owner and the type leave 97 ids; 90 keeps margin. */
const IDS_PER_STATEMENT = 90;

export const setTransactionsCategoryInput = z
  .object({
    ids: z.array(z.string().min(1)).min(1).max(200),
    /** The category of the expenses and refunds among them, and of the incomes. A kind left out keeps its own. */
    expense: z.string().min(1).optional(),
    income: z.string().min(1).optional(),
  })
  .refine((input) => input.expense !== undefined || input.income !== undefined);

export type SetTransactionsCategoryInput = z.infer<typeof setTransactionsCategoryInput>;

/**
 * Moves many movements to another category in one atomic batch (#175), one category per kind so an
 * expense category never lands on an income. Only the user's own movements that do not belong to a
 * transfer change; unknown or foreign ids are ignored. Returns how many changed.
 */
export async function setTransactionsCategory(
  db: Db,
  userId: string,
  input: SetTransactionsCategoryInput,
  effects?: PushEffects,
) {
  const targets = TRANSACTION_TYPES.flatMap((type) => {
    const categoryId = input[type];
    return categoryId ? [{ type, categoryId }] : [];
  });
  await Promise.all(targets.map((target) => assertCategory(db, userId, target)));

  const ids = [...new Set(input.ids)];
  const statements = targets.flatMap(({ type, categoryId }) =>
    Array.from({ length: Math.ceil(ids.length / IDS_PER_STATEMENT) }, (_, index) =>
      db
        .update(transaction)
        .set({ categoryId })
        .where(
          and(
            eq(transaction.userId, userId),
            eq(countedTypeSql, type),
            isNull(transaction.transferId),
            inArray(transaction.id, ids.slice(index * IDS_PER_STATEMENT, (index + 1) * IDS_PER_STATEMENT)),
          ),
        )
        .returning({ type: transaction.type, excluded: transaction.excluded }),
    ),
  );
  const updated = (await db.batch([statements[0]!, ...statements.slice(1)])).flat();
  // One check for the whole batch, by the rule of a single edit: only what counts as spent can cross a limit.
  if (input.expense && updated.some((row) => row.type === 'expense' && !row.excluded))
    await effects?.checkBudgets([input.expense]);
  return { updated: updated.length };
}

/** The category is the user's and of the kind it is given to, as when one movement is edited. */
async function assertCategory(
  db: Db,
  userId: string,
  { type, categoryId }: { type: 'income' | 'expense'; categoryId: string },
) {
  const { kind } = found(
    await db
      .select({ kind: category.kind })
      .from(category)
      .where(and(eq(category.id, categoryId), eq(category.userId, userId)))
      .get(),
    'category_not_found',
  );
  if (kind !== type) throw new AppError('category_kind_mismatch');
}
