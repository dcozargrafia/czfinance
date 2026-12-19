import { and, eq } from 'drizzle-orm';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import type { Locale } from '../../shared/locale';
import { fromCents } from '../../shared/money';
import { product } from '../accounts/account.schema';
import { importTransactions } from '../transactions/import-transactions';
import { bankAccountLink } from './bank-account-link.schema';
import { bankSyncRow } from './bank-sync-row.schema';

/**
 * One row waiting in the inbox, with the account it came from: what booking it as a movement or as
 * one side of a transfer needs. Empty unless the row is the caller's and still pending.
 */
export function pendingRow(db: Db, userId: string, id: string) {
  return db
    .select({
      id: bankSyncRow.id,
      type: bankSyncRow.type,
      amountCents: bankSyncRow.amountCents,
      bookedOn: bankSyncRow.bookedOn,
      title: bankSyncRow.title,
      description: bankSyncRow.description,
      externalId: bankSyncRow.externalId,
      currency: bankAccountLink.currency,
      linkId: bankAccountLink.id,
      productId: bankAccountLink.productId,
      productCurrency: product.currency,
    })
    .from(bankSyncRow)
    .innerJoin(
      bankAccountLink,
      and(eq(bankAccountLink.id, bankSyncRow.linkId), eq(bankAccountLink.userId, bankSyncRow.userId)),
    )
    .leftJoin(product, and(eq(product.id, bankAccountLink.productId), eq(product.userId, userId)))
    .where(and(eq(bankSyncRow.id, id), eq(bankSyncRow.userId, userId), eq(bankSyncRow.status, 'pending')))
    .get();
}

export type PendingRow = NonNullable<Awaited<ReturnType<typeof pendingRow>>>;

/**
 * Whether the inbox reads this row as a movement the user already has — the `duplicate` it shows.
 *
 * The verdict comes from the statement import's own dry run, exactly the one `getInbox` asks per
 * account and `acceptRows` refuses to book again, so "already recorded" has one definition rather
 * than a second one here.
 */
export async function alreadyRecorded(db: Db, userId: string, locale: Locale, row: PendingRow): Promise<boolean> {
  // Without a product the row has nowhere on the ledger to be compared with.
  if (!row.productId) throw new AppError('bank_sync_row_unmapped');
  const preview = await importTransactions(db, userId, locale, {
    source: { type: 'product', id: row.productId },
    dryRun: true,
    rows: [
      {
        type: row.type,
        amount: fromCents(row.amountCents),
        occurredAt: row.bookedOn,
        title: row.title ?? undefined,
        description: row.description ?? undefined,
        externalId: row.externalId,
      },
    ],
  });
  return preview.rows[0]?.duplicate ?? false;
}
