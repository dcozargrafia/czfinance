import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { card, product } from '../accounts/account.schema';
import { resolveSource, type SourceRef } from '../accounts/source';
import { ownedSource, tableOf } from './source-scope';

/** False while the account of a card, or the parent of a pocket, is closed. */
function parentIsOpen(ref: SourceRef) {
  if (ref.type === 'cash_wallet') return sql`true`;
  const parentId =
    ref.type === 'card'
      ? sql`(select ${card.productId} from ${card} where ${card.id} = ${ref.id})`
      : sql`(select child.parent_product_id from ${product} as child where child.id = ${ref.id})`;
  return sql`not exists (
    select 1 from ${product} as parent where parent.id = ${parentId} and parent.closed_at is not null
  )`;
}

/**
 * Reopens a source, always possible: it holds no money. The cards that closed with an account come back
 * with it; one closed on its own before stays closed. A card or a pocket waits for its account.
 */
export async function reopenSource(db: Db, userId: string, ref: SourceRef) {
  const source = await resolveSource(db, userId, ref);
  if (!source.closedAt) return { closedAt: null };
  const table = tableOf(ref.type);
  const reopen = db
    .update(table)
    .set({ closedAt: null })
    .where(and(ownedSource(userId, ref), parentIsOpen(ref)))
    .returning({ id: table.id });
  // Before the account, while it still has the instant they share.
  const reopenCards = db
    .update(card)
    .set({ closedAt: null })
    .where(
      and(
        eq(card.userId, userId),
        eq(card.productId, ref.id),
        sql`${card.closedAt} = (select ${product.closedAt} from ${product} where ${product.id} = ${ref.id} and ${product.userId} = ${userId})`,
      ),
    );
  const reopened = ref.type === 'product' ? (await db.batch([reopenCards, reopen]))[1] : await reopen;
  if (reopened.length === 0) throw new AppError('source_parent_closed', 409);
  return { closedAt: null };
}
