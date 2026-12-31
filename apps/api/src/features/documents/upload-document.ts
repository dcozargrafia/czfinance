import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../../db';
import { AppError } from '../../shared/errors';
import { SOURCE_TYPES, resolveSource, sourceColumns, sourceRefOf } from '../accounts/source';
import { user } from '../auth/auth.schema';
import { GUEST_DOCUMENT_LIMIT, isAllowedDocumentType, MAX_DOCUMENT_BYTES, mediaType } from './document-rules';
import type { DocumentBucket } from './document-bucket';
import { document } from './document.schema';

/** Multipart form of an upload: the file plus the source it belongs to. */
export const uploadDocumentInput = z.object({
  sourceType: z.enum(SOURCE_TYPES),
  sourceId: z.string().min(1),
  name: z.string().trim().max(200).optional(),
  file: z.instanceof(File),
});

export type UploadDocumentInput = z.infer<typeof uploadDocumentInput>;

/**
 * The user's own row while one more file of this size fits: always for an account, and up to
 * `GUEST_DOCUMENT_LIMIT` for a guest.
 */
const withRoomFor = (userId: string, sizeBytes: number) =>
  and(
    eq(user.id, userId),
    sql`(coalesce(${user.isAnonymous}, 0) = 0 or (
      select count(*) < ${GUEST_DOCUMENT_LIMIT.files}
        and coalesce(sum(owned.size_bytes), 0) + ${sizeBytes} <= ${GUEST_DOCUMENT_LIMIT.bytes}
      from ${document} as owned where owned.user_id = ${userId}
    ))`,
  );

export async function uploadDocument(bucket: DocumentBucket, db: Db, userId: string, input: UploadDocumentInput) {
  const source = await resolveSource(db, userId, { type: input.sourceType, id: input.sourceId });
  const contentType = mediaType(input.file.type);
  if (!isAllowedDocumentType(contentType)) throw new AppError('document_type_not_allowed', 415);
  if (input.file.size > MAX_DOCUMENT_BYTES) throw new AppError('document_too_large', 413);

  const room = withRoomFor(userId, input.file.size);
  // Asked before the file is stored, and again in the insert, so the limit also holds for uploads sent together.
  if (!(await db.select({ id: user.id }).from(user).where(room).get())) throw new AppError('guest_document_limit', 409);

  const id = crypto.randomUUID();
  // The key never comes from the file name; namespacing by owner keeps one user's objects apart.
  const r2Key = `${userId}/${id}`;
  // Object first: an object without a row is invisible, a row without its object is a broken download.
  // If the D1 insert fails, clean up the R2 object best-effort so no orphan blob leaks.
  await bucket.put(r2Key, input.file, { httpMetadata: { contentType } });
  try {
    const columns = sourceColumns(source.ref);
    // One select over the user's own row, so the file is recorded only while it fits.
    const [row] = await db
      .insert(document)
      .select(
        db
          .select({
            id: sql`${id}`.as('id'),
            userId: user.id,
            productId: sql`${columns.productId}`.as('product_id'),
            cashWalletId: sql`${columns.cashWalletId}`.as('cash_wallet_id'),
            cardId: sql`${columns.cardId}`.as('card_id'),
            name: sql`${(input.name ?? input.file.name) || 'document'}`.as('name'),
            contentType: sql`${contentType}`.as('content_type'),
            sizeBytes: sql`${input.file.size}`.as('size_bytes'),
            r2Key: sql`${r2Key}`.as('r2_key'),
            createdAt: sql`${Date.now()}`.as('created_at'),
          })
          .from(user)
          .where(room),
      )
      .returning();
    if (!row) throw new AppError('guest_document_limit', 409);
    return toDocumentView(row);
  } catch (err) {
    await bucket.delete(r2Key).catch(() => {});
    throw err;
  }
}

export const toDocumentView = (row: typeof document.$inferSelect) => ({
  id: row.id,
  source: sourceRefOf(row),
  name: row.name,
  contentType: row.contentType,
  sizeBytes: row.sizeBytes,
  createdAt: row.createdAt.toISOString(),
});
