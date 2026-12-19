import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { ownerId } from '../auth/owner';
import { createdAt } from '../../shared/schema-columns';

/**
 * The user's own Enable Banking application credentials: one row per user. Only the sealed key is
 * stored, and no query selects it into a response.
 */
export const bankCredential = sqliteTable('bank_credential', {
  userId: ownerId().primaryKey(),
  /** The application ID the user registered with Enable Banking; it is not secret. */
  appId: text('app_id').notNull(),
  /** The private key, AES-GCM sealed with the instance secret and the user id as AAD. */
  keyCiphertext: text('key_ciphertext').notNull(),
  keyIv: text('key_iv').notNull(),
  createdAt: createdAt(),
});
