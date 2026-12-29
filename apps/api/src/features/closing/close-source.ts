import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { card, product } from '../accounts/account.schema';
import type { SourceRef } from '../accounts/source';
import { readClosingState } from './get-closing-state';
import { fingerprint, ownedSource, tableOf } from './source-scope';

/**
 * Closes a source, and the open cards of an account with it (design D17). Nothing is deleted: its past
 * still counts everywhere, and it takes no new movements until it is reopened.
 *
 * The write itself compares what the check read, so a movement that lands in between refuses the close.
 * One that comes later is refused by `accounts/open-guard.ts`.
 */
export async function closeSource(db: Db, userId: string, ref: SourceRef) {
  const { seen, view } = await readClosingState(db, userId, ref);
  if (view.closedAt) return { closedAt: view.closedAt };
  if (view.blockers.length) throw new AppError('source_not_closable', 409, view.blockers);
  const table = tableOf(ref.type);
  // The cards carry the same instant as their account: that is how reopening knows which ones to bring back.
  const closedAt = new Date();
  const close = db
    .update(table)
    .set({ closedAt })
    .where(and(ownedSource(userId, ref), isNull(table.closedAt), sql`${fingerprint(userId, ref)} = ${seen}`))
    .returning({ id: table.id });
  const closeCards = db
    .update(card)
    .set({ closedAt })
    .where(
      and(
        eq(card.userId, userId),
        eq(card.productId, ref.id),
        isNull(card.closedAt),
        sql`exists (select 1 from ${product} where ${product.id} = ${ref.id} and ${product.closedAt} = ${closedAt.getTime()})`,
      ),
    );
  const [closed] = await db.batch([close, ...(ref.type === 'product' ? [closeCards] : [])]);
  if (closed.length === 0) throw new AppError('source_changed', 409);
  return { closedAt: closedAt.toISOString() };
}
