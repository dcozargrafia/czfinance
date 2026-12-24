import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { Db } from '../../db';

/** Every table that carries a `user_id`, in a stable order for assertions and introspected deletes. */
export const tablesWithUserId = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(
      `SELECT m.name AS name FROM sqlite_master m, pragma_table_info(m.name) c
       WHERE m.type = 'table' AND c.name = 'user_id' ORDER BY m.name`,
    )
    .all() as { name: string }[];

const countWhere = (sqlite: DatabaseSync, table: string, column: string, value: string) =>
  (sqlite.prepare(`SELECT count(*) AS n FROM "${table}" WHERE ${column} = ?`).get(value) as { n: number }).n;

/** How many rows a user owns in every owned table, plus its auth-only `verification` rows and user row. */
export function ownedCounts(sqlite: DatabaseSync, userId: string): Record<string, number> {
  const counts: Record<string, number> = { user: countWhere(sqlite, 'user', 'id', userId) };
  for (const { name } of tablesWithUserId(sqlite)) counts[name] = countWhere(sqlite, name, 'user_id', userId);
  counts.verification = countWhere(sqlite, 'verification', 'value', userId);
  return counts;
}

/** A row in every table a user owns, so a delete test can prove none was left behind. */
export async function seedUserEverywhere(sqlite: DatabaseSync, db: Db, userId: string, tag: string) {
  const { seedDemo } = await import('../demo/seed-demo.ts');
  await seedDemo(db, userId, 'en');

  const one = <T>(sql: string, ...params: SQLInputValue[]) => sqlite.prepare(sql).get(...params) as T;
  const run = (sql: string, ...params: SQLInputValue[]) => {
    sqlite.prepare(sql).run(...params);
  };

  const productId = one<{ id: string }>('SELECT id FROM product WHERE user_id = ?', userId).id;
  const cardId = one<{ id: string }>('SELECT id FROM card WHERE user_id = ?', userId).id;
  const categoryId = one<{ id: string }>('SELECT id FROM category WHERE user_id = ?', userId).id;

  // Retired (#130): nothing writes it, but what a user stored before is still theirs.
  run(
    `INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES (?, ?, 'Shop', 'business', 1000)`,
    `contact-${tag}`,
    userId,
  );
  run(
    `INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at)
     VALUES (?, ?, ?, '2026-03-15', '2026-03-25', 50000, 1000)`,
    `stmt-${tag}`,
    userId,
    cardId,
  );
  run(
    `INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id,
      frequency, starts_on, next_due_on, active, created_at)
     VALUES (?, ?, ?, 10000, 'COP', ?, ?, 'monthly', '2026-03-01', '2026-04-01', 1, 1000)`,
    `rtransfer-${tag}`,
    userId,
    `Recurring ${tag}`,
    productId,
    productId,
  );
  run(
    `INSERT INTO document (id, user_id, product_id, name, content_type, size_bytes, r2_key, created_at)
     VALUES (?, ?, ?, 'contract.pdf', 'application/pdf', 1234, ?, 1000)`,
    `doc-${tag}`,
    userId,
    productId,
    `r2-key-${tag}`,
  );
  run(
    `INSERT INTO bank_credential (user_id, app_id, key_ciphertext, key_iv, created_at)
     VALUES (?, ?, ?, ?, 1000)`,
    userId,
    `app-${tag}`,
    `SECRET-CIPHERTEXT-${tag}`,
    `SECRET-IV-${tag}`,
  );
  run(
    `INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, created_at)
     VALUES (?, ?, ?, ?, ?, 1000)`,
    `push-${tag}`,
    userId,
    `SECRET-ENDPOINT-${tag}`,
    `SECRET-P256DH-${tag}`,
    `SECRET-AUTH-${tag}`,
  );
  run(
    `INSERT INTO savings_goal (id, user_id, name, target_cents, currency, active, created_at)
     VALUES (?, ?, 'Trip', 500000, 'COP', 1, 1000)`,
    `goal-${tag}`,
    userId,
  );
  run(
    `INSERT INTO savings_contribution (id, user_id, goal_id, amount_cents, contributed_on, created_at)
     VALUES (?, ?, ?, 25000, '2026-03-10', 1000)`,
    `contribution-${tag}`,
    userId,
    `goal-${tag}`,
  );
  run(
    `INSERT INTO expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at)
     VALUES (?, ?, 'Salary', 3000000, 'COP', 'monthly', '2026-04-01', 1, 1000)`,
    `income-${tag}`,
    userId,
  );
  run(
    `INSERT INTO webhook (id, user_id, url, secret, active, created_at)
     VALUES (?, ?, 'https://hooks.example.test/due', ?, 1, 1000)`,
    `hook-${tag}`,
    userId,
    `SECRET-WEBHOOK-${tag}`,
  );
  run(
    `INSERT INTO subscription_dismissal (id, user_id, key, created_at)
     VALUES (?, ?, 'subscription-key-${tag}', 1000)`,
    `dismissal-${tag}`,
    userId,
  );
  run(
    `INSERT INTO budget (id, user_id, category_id, amount_cents, currency, created_at)
     VALUES (?, ?, ?, 200000, 'COP', 1000)`,
    `budget-${tag}`,
    userId,
    categoryId,
  );
  run(
    `INSERT INTO bank_connection (id, user_id, aspsp_name, aspsp_country, session_id, status, auth_state, created_at)
     VALUES (?, ?, 'Bank', 'ES', ?, 'active', ?, 1000)`,
    `connection-${tag}`,
    userId,
    `SECRET-SESSION-${tag}`,
    `SECRET-STATE-${tag}`,
  );
  run(
    `INSERT INTO bank_account_link (id, user_id, connection_id, identification_hash, eb_account_uid, display_name,
      currency, iban_last4, product_id)
     VALUES (?, ?, ?, ?, ?, 'Checking', 'COP', '4417', ?)`,
    `link-${tag}`,
    userId,
    `connection-${tag}`,
    `hash-${tag}`,
    `uid-${tag}`,
    productId,
  );
  run(
    `INSERT INTO bank_sync_row (id, user_id, link_id, external_id, type, amount_cents, booked_on, title, status, created_at)
     VALUES (?, ?, ?, ?, 'expense', 12000, '2026-03-12', 'Synced movement', 'pending', 1000)`,
    `syncrow-${tag}`,
    userId,
    `link-${tag}`,
    `external-${tag}`,
  );

  // Auth-owned rows: OAuth clients and tokens, and a reset-token row keyed by the user id in `value`.
  const session = one<{ id: string; token: string }>(
    'SELECT id, token FROM session WHERE user_id = ? ORDER BY created_at LIMIT 1',
    userId,
  );
  run(
    `INSERT INTO oauth_client (id, client_id, user_id, redirect_uris) VALUES (?, ?, ?, '[]')`,
    `client-${tag}`,
    `client-id-${tag}`,
    userId,
  );
  run(
    `INSERT INTO oauth_refresh_token (id, token, client_id, user_id, expires_at, created_at, scopes)
     VALUES (?, ?, ?, ?, 9999999999999, 1, '[]')`,
    `refresh-${tag}`,
    `refresh-token-${tag}`,
    `client-id-${tag}`,
    userId,
  );
  run(
    `INSERT INTO oauth_access_token (id, token, client_id, user_id, refresh_id, session_id, expires_at, created_at, scopes)
     VALUES (?, ?, ?, ?, ?, ?, 9999999999999, 1, '[]')`,
    `access-${tag}`,
    `access-token-${tag}`,
    `client-id-${tag}`,
    userId,
    `refresh-${tag}`,
    session.id,
  );
  run(
    `INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at, updated_at) VALUES (?, ?, ?, '[]', 1, 1)`,
    `consent-${tag}`,
    `client-id-${tag}`,
    userId,
  );
  run(
    `INSERT INTO verification (id, identifier, value, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, 9999999999999, 1000, 1000)`,
    `verification-${tag}`,
    `reset-password:seed-${tag}`,
    userId,
  );
  run(`UPDATE account SET access_token = ? WHERE user_id = ?`, `SECRET-ACCOUNT-${tag}`, userId);

  return { r2Keys: [`r2-key-${tag}`], sessionId: session.id, sessionToken: session.token };
}

/** Stores a credential sealed with the test bank key, so a revoke would really reach the provider. */
export async function sealBankCredential(sqlite: DatabaseSync, userId: string, bankKey: string) {
  const { aesKeyFrom, encrypt } = await import('../../shared/aes-gcm.ts');
  const { keys } = await import('../../test/bank-sync-provider.ts');
  const { pem } = await keys();
  const sealed = await encrypt(pem, userId, await aesKeyFrom(bankKey));
  sqlite
    .prepare(
      `INSERT INTO bank_credential (user_id, app_id, key_ciphertext, key_iv, created_at)
       VALUES (?, 'app-sealed', ?, ?, 1000)
       ON CONFLICT(user_id) DO UPDATE SET
         app_id = excluded.app_id,
         key_ciphertext = excluded.key_ciphertext,
         key_iv = excluded.key_iv`,
    )
    .run(userId, sealed.ciphertext, sealed.iv);
}

/** A test bucket that records every `delete` argument, so the R2 cascade is observable. */
export function recordingBucket() {
  const deleteCalls: unknown[] = [];
  const bucket = {
    put: async () => null,
    get: async () => null,
    delete: async (key: string | string[]) => {
      deleteCalls.push(key);
    },
  };
  return { bucket, deleteCalls };
}

export const deleteRequest = (
  cookie: string | undefined,
  body: { password: string; confirmation: string } = { password: 'password123', confirmation: 'ana@example.com' },
) => ({
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    ...(cookie ? { cookie } : {}),
  },
  body: JSON.stringify(body),
});

export const demote = (sqlite: DatabaseSync, userId: string) => {
  sqlite.prepare(`UPDATE user SET role = 'user' WHERE id = ?`).run(userId);
};
