import type { DocumentBucket } from './document-bucket';

/** R2 deletes at most 1000 keys per call. */
const R2_DELETE_CHUNK = 1000;

/**
 * Deletes the files of rows that are already gone, trying each call twice. It never throws, because the
 * rows cannot come back: it returns how many files are left, and the caller logs the number.
 */
export async function deleteStoredFiles(
  bucket: Pick<DocumentBucket<string | string[]>, 'delete'>,
  keys: string[],
): Promise<number> {
  let left = 0;
  for (let i = 0; i < keys.length; i += R2_DELETE_CHUNK) {
    const chunk = keys.slice(i, i + R2_DELETE_CHUNK);
    try {
      await bucket.delete(chunk).catch(() => bucket.delete(chunk));
    } catch {
      left += chunk.length;
    }
  }
  return left;
}
