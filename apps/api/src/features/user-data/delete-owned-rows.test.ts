import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableName } from 'drizzle-orm';
import { openTestDb } from '../../test/fake-d1.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { guestOwnedTables } = await import('../demo/move-guest-data.ts');
const { authOwnedTables, deleteOwnedRows } = await import('./delete-owned-rows.ts');

/** Every table that carries a `user_id`. */
const tablesWithUserId = (sqlite: ReturnType<typeof openTestDb>['sqlite']) =>
  sqlite
    .prepare(
      `SELECT m.name AS name FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'user_id'`,
    )
    .all() as { name: string }[];

/** One row per table a user owns, including auth rows and a reset token keyed by `value`. */
const seedOwner = (sqlite: ReturnType<typeof openTestDb>['sqlite'], owner: string) => {
  const run = (sql: string, ...params: (string | number)[]) => sqlite.prepare(sql).run(...params);
  const id = (name: string) => `${owner}-${name}`;
  run(
    `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, 'Owner', ?, 0, 0, 1, 1)`,
    owner,
    `${owner}@example.test`,
  );
  run(
    `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at) VALUES (?, 'CO', 'en', 'America/Bogota', 'COP', 1)`,
    owner,
  );
  run(`INSERT INTO user_currency (user_id, code) VALUES (?, 'COP')`, owner);
  run(
    `INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, 'Food', 'expense', 1)`,
    id('category'),
    owner,
  );
  run(`INSERT INTO bank (id, user_id, name, created_at) VALUES (?, ?, 'Bank', 1)`, id('bank'), owner);
  run(
    `INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES (?, ?, ?, 'Checking', 1)`,
    id('bank-account'),
    owner,
    id('bank'),
  );
  run(
    `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES (?, ?, ?, 'checking', 'Card', 'COP', 1)`,
    id('product'),
    owner,
    id('bank-account'),
  );
  run(
    `INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES (?, ?, 'Cash', 'COP', 1)`,
    id('wallet'),
    owner,
  );
  run(
    `INSERT INTO card (id, user_id, product_id, kind, name, created_at) VALUES (?, ?, ?, 'credit', 'Visa', 1)`,
    id('card'),
    owner,
    id('product'),
  );
  run(
    `INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents) VALUES (?, ?, ?, '2026-01-31', '2026-02-15', 0)`,
    id('statement'),
    owner,
    id('card'),
  );
  run(
    `INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES (?, ?, 'Shop', 'business', 1)`,
    id('contact'),
    owner,
  );
  run(
    `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, category_id, product_id, occurred_at) VALUES (?, ?, 'expense', 100, 'COP', ?, ?, 1)`,
    id('tx'),
    owner,
    id('category'),
    id('product'),
  );
  run(
    `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, category_id, card_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'Gym', 100, 'COP', ?, ?, 'monthly', 1, 2, 1, 1)`,
    id('rec-expense'),
    owner,
    id('category'),
    id('card'),
  );
  run(
    `INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_cash_wallet_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'Save', 100, 'COP', ?, ?, 'monthly', 1, 2, 1, 1)`,
    id('rec-transfer'),
    owner,
    id('product'),
    id('wallet'),
  );
  run(
    `INSERT INTO balance_adjustment (id, user_id, currency, observed_balance_cents, delta_cents, adjusted_at, product_id) VALUES (?, ?, 'COP', 100, 100, 1, ?)`,
    id('adjustment'),
    owner,
    id('product'),
  );
  run(
    `INSERT INTO transfer (id, user_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, from_product_id, to_cash_wallet_id) VALUES (?, ?, 100, 'COP', 100, 'COP', 1, ?, ?)`,
    id('transfer'),
    owner,
    id('product'),
    id('wallet'),
  );
  run(
    `INSERT INTO document (id, user_id, name, content_type, size_bytes, r2_key, product_id) VALUES (?, ?, 'Terms', 'application/pdf', 1, 'r2-key', ?)`,
    id('document'),
    owner,
    id('product'),
  );
  run(
    `INSERT INTO bank_credential (user_id, app_id, key_ciphertext, key_iv) VALUES (?, 'app', 'ciphertext', 'iv')`,
    owner,
  );
  run(
    `INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, 'p256dh', 'auth')`,
    id('push'),
    owner,
    `https://push.example/${owner}`,
  );
  run(
    `INSERT INTO savings_goal (id, user_id, name, target_cents, currency) VALUES (?, ?, 'Goal', 100, 'COP')`,
    id('goal'),
    owner,
  );
  run(
    `INSERT INTO savings_contribution (id, user_id, goal_id, amount_cents, contributed_on) VALUES (?, ?, ?, 100, '2026-01-01')`,
    id('contribution'),
    owner,
    id('goal'),
  );
  run(
    `INSERT INTO expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, counterparty_id) VALUES (?, ?, 'Salary', 100, 'COP', 'monthly', '2026-01-01', ?)`,
    id('income'),
    owner,
    id('contact'),
  );
  run(
    `INSERT INTO webhook (id, user_id, url, secret, created_at) VALUES (?, ?, ?, 'secret', 1)`,
    id('hook'),
    owner,
    `https://hook.example/${owner}`,
  );
  run(
    `INSERT INTO subscription_dismissal (id, user_id, key, created_at) VALUES (?, ?, 'sub', 1)`,
    id('dismissal'),
    owner,
  );
  run(
    `INSERT INTO budget (id, user_id, category_id, amount_cents, currency) VALUES (?, ?, ?, 100, 'COP')`,
    id('budget'),
    owner,
    id('category'),
  );
  run(
    `INSERT INTO bank_connection (id, user_id, aspsp_name, aspsp_country, status, created_at) VALUES (?, ?, 'Bank', 'CO', 'active', 1)`,
    id('connection'),
    owner,
  );
  run(
    `INSERT INTO bank_account_link (id, user_id, connection_id, identification_hash, eb_account_uid, currency, product_id) VALUES (?, ?, ?, 'hash', 'uid', 'COP', ?)`,
    id('link'),
    owner,
    id('connection'),
    id('product'),
  );
  run(
    `INSERT INTO bank_sync_row (id, user_id, link_id, external_id, type, amount_cents, booked_on, status) VALUES (?, ?, ?, 'external', 'expense', 100, '2026-01-01', 'pending')`,
    id('sync-row'),
    owner,
    id('link'),
  );
  run(
    `INSERT INTO session (id, expires_at, token, updated_at, user_id) VALUES (?, 9999999999999, ?, 1, ?)`,
    id('session'),
    id('session-token'),
    owner,
  );
  run(
    `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?, 'credential', 'credential', ?, 1, 1)`,
    id('auth-account'),
    owner,
  );
  run(
    `INSERT INTO oauth_client (id, client_id, user_id, redirect_uris) VALUES (?, ?, ?, '[]')`,
    id('client'),
    id('client-id'),
    owner,
  );
  run(
    `INSERT INTO oauth_refresh_token (id, token, client_id, user_id, expires_at, created_at, scopes) VALUES (?, ?, ?, ?, 9999999999999, 1, '[]')`,
    id('refresh'),
    id('refresh-token'),
    id('client-id'),
    owner,
  );
  run(
    `INSERT INTO oauth_access_token (id, token, client_id, user_id, refresh_id, session_id, expires_at, created_at, scopes) VALUES (?, ?, ?, ?, ?, ?, 9999999999999, 1, '[]')`,
    id('access'),
    id('access-token'),
    id('client-id'),
    owner,
    id('refresh'),
    id('session'),
  );
  run(
    `INSERT INTO oauth_consent (id, client_id, user_id, scopes, created_at, updated_at) VALUES (?, ?, ?, '[]', 1, 1)`,
    id('consent'),
    id('client-id'),
    owner,
  );
  run(
    `INSERT INTO verification (id, identifier, value, expires_at) VALUES (?, ?, ?, 9999999999999)`,
    id('verification'),
    `reset-${owner}`,
    owner,
  );
};

test('every table with a user_id is covered by deleteOwnedRows', () => {
  const { sqlite } = openTestDb();
  const covered = new Set<string>([...guestOwnedTables, ...authOwnedTables].map((table) => getTableName(table)));
  const missing = tablesWithUserId(sqlite)
    .map(({ name }) => name)
    .filter((name) => !covered.has(name));
  assert.deepEqual(missing, [], 'tables with a user_id column missing from guestOwnedTables and the auth-owned list');
});

test('deleting one user in one batch removes every row it owns and leaves another user untouched', async () => {
  const { sqlite, d1 } = openTestDb();
  seedOwner(sqlite, 'user-a');
  seedOwner(sqlite, 'user-b');
  sqlite
    .prepare(
      `INSERT INTO verification (id, identifier, value, expires_at) VALUES ('verification-other', 'other', 'not-a-user', 9999999999999)`,
    )
    .run();
  sqlite.prepare(`INSERT INTO invite (id, token_hash, created_by) VALUES ('invite-1', 'token-hash', 'user-a')`).run();
  const db = createDb(d1);

  await db.batch(deleteOwnedRows(db, 'user-a'));

  const users = sqlite.prepare(`SELECT id FROM user ORDER BY id`).all() as { id: string }[];
  assert.deepEqual(
    users.map((row) => row.id),
    ['user-b'],
  );
  for (const { name } of tablesWithUserId(sqlite)) {
    const gone = sqlite.prepare(`SELECT count(*) AS n FROM "${name}" WHERE user_id = 'user-a'`).get() as { n: number };
    assert.equal(gone.n, 0, `${name} still holds rows of the deleted user`);
    const kept = sqlite.prepare(`SELECT count(*) AS n FROM "${name}" WHERE user_id = 'user-b'`).get() as { n: number };
    assert.equal(kept.n, 1, `${name} lost rows of the other user`);
  }
  const deletedVerification = sqlite.prepare(`SELECT count(*) AS n FROM verification WHERE value = 'user-a'`).get() as {
    n: number;
  };
  assert.equal(deletedVerification.n, 0, 'the deleted user’s verification token is gone');
  const verification = sqlite.prepare(`SELECT value FROM verification ORDER BY value`).all() as { value: string }[];
  assert.deepEqual(
    verification.map((row) => row.value),
    ['not-a-user', 'user-b'],
  );
  const invite = sqlite.prepare(`SELECT created_by AS createdBy FROM invite WHERE id = 'invite-1'`).get() as {
    createdBy: string | null;
  };
  assert.equal(invite.createdBy, null, 'invite.created_by becomes NULL through the migration FK');
});
