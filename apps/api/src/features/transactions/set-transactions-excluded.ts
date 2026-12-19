import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { transaction } from './transaction.schema';

/** D1 takes 100 bound parameters per statement: the owner and the flag leave 98 ids; 90 keeps margin. */
const IDS_PER_STATEMENT = 90;

export const setTransactionsExcludedInput = z.object({
  ids: z.array(z.string().min(1)).min(1).max(200).describe('The movements to mark or unmark'),
  excluded: z.boolean().describe('True leaves them out of income and expense reports; false counts them again'),
});

export type SetTransactionsExcludedInput = z.infer<typeof setTransactionsExcludedInput>;

/**
 * Marks or unmarks many movements in one atomic batch (S6). Only the user's own movements that do
 * not belong to a transfer change; unknown or foreign ids are ignored. Returns how many changed.
 */
export async function setTransactionsExcluded(db: Db, userId: string, input: SetTransactionsExcludedInput) {
  const ids = [...new Set(input.ids)];
  const statements = [];
  for (let index = 0; index < ids.length; index += IDS_PER_STATEMENT) {
    statements.push(
      db
        .update(transaction)
        .set({ excluded: input.excluded })
        .where(
          and(
            eq(transaction.userId, userId),
            isNull(transaction.transferId),
            inArray(transaction.id, ids.slice(index, index + IDS_PER_STATEMENT)),
          ),
        )
        .returning({ id: transaction.id }),
    );
  }
  const results = await db.batch([statements[0]!, ...statements.slice(1)]);
  return { updated: results.reduce((total, rows) => total + rows.length, 0) };
}
