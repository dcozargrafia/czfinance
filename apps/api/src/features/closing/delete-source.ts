import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { bank, bankAccount, product } from '../accounts/account.schema';
import { resolveSource, sourceColumns, type SourceRef } from '../accounts/source';
import { balanceAdjustment } from '../balance-adjustments/balance-adjustment.schema';
import { hasChildren, hasHistory, ownedSource, tableOf } from './source-scope';

/** The opening balance of the source, the only thing that goes with it. */
const openingOf = (userId: string, ref: SourceRef) => {
  const { productId, cashWalletId, cardId } = sourceColumns(ref);
  return and(
    eq(balanceAdjustment.userId, userId),
    eq(balanceAdjustment.isOpening, true),
    productId
      ? eq(balanceAdjustment.productId, productId)
      : cashWalletId
        ? eq(balanceAdjustment.cashWalletId, cashWalletId)
        : eq(balanceAdjustment.cardId, cardId!),
  );
};

/**
 * Deletes a source created by mistake: one with no history, card or pocket (design D17). The rule is in
 * each statement, so a movement that lands in between keeps it. The bank account and the bank left
 * empty go too: they hold nothing, and no screen could remove them.
 */
export async function deleteSource(db: Db, userId: string, ref: SourceRef) {
  await resolveSource(db, userId, ref);
  const table = tableOf(ref.type);
  const unused = sql`not ${hasHistory(userId, ref)} and not ${hasChildren(ref)}`;
  const removeOpening = db.delete(balanceAdjustment).where(and(openingOf(userId, ref), unused));
  const remove = db
    .delete(table)
    .where(and(ownedSource(userId, ref), unused))
    .returning({ id: table.id });

  const home =
    ref.type === 'product'
      ? await db
          .select({ accountId: bankAccount.id, bankId: bankAccount.bankId })
          .from(product)
          .innerJoin(bankAccount, eq(bankAccount.id, product.bankAccountId))
          .where(ownedSource(userId, ref))
          .get()
      : undefined;
  const removeHome = home
    ? [
        db
          .delete(bankAccount)
          .where(
            and(
              eq(bankAccount.id, home.accountId),
              eq(bankAccount.userId, userId),
              sql`not exists (select 1 from ${product} where ${product.bankAccountId} = ${home.accountId})`,
            ),
          ),
        db
          .delete(bank)
          .where(
            and(
              eq(bank.id, home.bankId),
              eq(bank.userId, userId),
              sql`not exists (select 1 from ${bankAccount} where ${bankAccount.bankId} = ${home.bankId})`,
            ),
          ),
      ]
    : [];
  const [, removed] = await db.batch([removeOpening, remove, ...removeHome]);
  if (removed.length === 0) throw new AppError('source_not_deletable', 409);
  return { deleted: true };
}
