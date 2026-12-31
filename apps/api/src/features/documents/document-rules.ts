/** Upload rules: PDF and common images, up to 10 MB. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/** What a guest may keep, all its files together: enough to try the feature. An account has no such limit. */
export const GUEST_DOCUMENT_LIMIT = { files: 5, bytes: 10 * 1024 * 1024 };

export const DOCUMENT_CONTENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const;

/** Ready for `<input type="file" accept={DOCUMENT_ACCEPT}>`. */
export const DOCUMENT_ACCEPT = DOCUMENT_CONTENT_TYPES.join(',');

/** The bare media type: browsers may send "image/jpeg; charset=binary". */
export const mediaType = (contentType: string) => contentType.split(';')[0]!.trim().toLowerCase();

export const isAllowedDocumentType = (contentType: string) =>
  (DOCUMENT_CONTENT_TYPES as readonly string[]).includes(mediaType(contentType));
