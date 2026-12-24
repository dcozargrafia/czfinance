import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';

const { seedDemo } = await import('../demo/seed-demo.ts');
const { guestOwnedTables } = await import('../demo/move-guest-data.ts');

type App = ReturnType<typeof createTestApp>;

/** A row in every table a guest owns, with sentinel values in every excluded column. */
async function seedUserEverywhere(app: App, userId: string, tag: string) {
  const { sqlite, db } = app;
  await seedDemo(db, userId, 'en');

  const one = <T>(sql: string, ...params: (string | number | null)[]) => sqlite.prepare(sql).get(...params) as T;
  const run = (sql: string, ...params: (string | number | null)[]) => {
    sqlite.prepare(sql).run(...params);
  };

  const bankAccountId = one<{ id: string }>('SELECT id FROM bank_account WHERE user_id = ?', userId).id;
  const productId = one<{ id: string }>('SELECT id FROM product WHERE user_id = ?', userId).id;
  const walletId = one<{ id: string }>('SELECT id FROM cash_wallet WHERE user_id = ?', userId).id;
  const cardId = one<{ id: string }>('SELECT id FROM card WHERE user_id = ?', userId).id;
  const categoryId = one<{ id: string }>('SELECT id FROM category WHERE user_id = ?', userId).id;

  // Retired (#130): nothing writes it, but what a user stored before is still theirs to export.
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
    `SECRET-R2-${tag}`,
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

  // Auth tables are never exported: sentinels in a verification row, the account and a session token.
  run(
    `INSERT INTO verification (id, identifier, value, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, 9999999999999, 1000, 1000)`,
    `verification-${tag}`,
    `reset:${userId}`,
    `SECRET-VERIFICATION-${tag}`,
  );
  run(`UPDATE account SET access_token = ? WHERE user_id = ?`, `SECRET-ACCOUNT-${tag}`, userId);

  const sessionToken = one<{ token: string }>('SELECT token FROM session WHERE user_id = ? LIMIT 1', userId).token;
  return {
    bankAccountId,
    sessionToken,
    secrets: [
      `SECRET-R2-${tag}`,
      `SECRET-CIPHERTEXT-${tag}`,
      `SECRET-IV-${tag}`,
      `SECRET-ENDPOINT-${tag}`,
      `SECRET-P256DH-${tag}`,
      `SECRET-AUTH-${tag}`,
      `SECRET-WEBHOOK-${tag}`,
      `SECRET-SESSION-${tag}`,
      `SECRET-STATE-${tag}`,
      `SECRET-VERIFICATION-${tag}`,
      `SECRET-ACCOUNT-${tag}`,
      sessionToken,
    ],
    walletId,
  };
}

const count = (sqlite: DatabaseSync, table: string) =>
  (sqlite.prepare(`SELECT count(*) AS n FROM "${table}"`).get() as { n: number }).n;

test('GET /api/user-data/export answers an attachment with every owned table for the caller only (S1)', async () => {
  const app = createTestApp();
  const a = await app.signUp('ana@example.com', 'password123', 'Ana');
  const b = await app.signUp('beto@example.com', 'password123', 'Beto');
  const seededA = await seedUserEverywhere(app, a.userId, 'a');
  const seededB = await seedUserEverywhere(app, b.userId, 'b');

  const res = await app.request('/api/user-data/export', { headers: { cookie: a.cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /^application\/json/);
  assert.match(
    res.headers.get('content-disposition') ?? '',
    /^attachment; filename="czfinance-export-\d{4}-\d{2}-\d{2}\.json"$/,
  );

  const text = await res.text();
  const body = JSON.parse(text) as {
    format: string;
    version: number;
    exportedAt: string;
    user: { name: string; email: string; createdAt: string };
    tables: Record<string, Array<Record<string, unknown>>>;
  };

  assert.equal(body.format, 'czfinance-export');
  assert.equal(body.version, 1);
  assert.ok(!Number.isNaN(Date.parse(body.exportedAt)));
  assert.deepEqual(Object.keys(body.user).sort(), ['createdAt', 'email', 'name']);
  assert.equal(body.user.name, 'Ana');
  assert.equal(body.user.email, 'ana@example.com');
  assert.equal(typeof body.user.createdAt, 'string');

  const { getTableName } = await import('drizzle-orm');
  const tableNames = guestOwnedTables.map((table) => getTableName(table)).sort();
  assert.deepEqual(Object.keys(body.tables).sort(), tableNames);

  for (const [name, rows] of Object.entries(body.tables)) {
    if (name === 'push_subscription') {
      assert.deepEqual(rows, [], 'push_subscription is present but carries no device credentials');
      continue;
    }
    assert.ok(rows.length > 0, `${name} should have rows`);
    assert.ok(
      rows.every((row) => row.userId === a.userId),
      `${name} must only carry the caller's rows`,
    );
  }

  // Every excluded column is absent, not merely empty.
  const credential = body.tables.bank_credential![0]!;
  assert.equal(credential.appId, 'app-a');
  assert.ok(!('keyCiphertext' in credential) && !('keyIv' in credential));
  const hook = body.tables.webhook![0]!;
  assert.ok(!('secret' in hook));
  const doc = body.tables.document![0]!;
  assert.ok(!('r2Key' in doc));
  const connection = body.tables.bank_connection![0]!;
  assert.ok(!('sessionId' in connection) && !('authState' in connection));

  for (const secret of [...seededA.secrets, ...seededB.secrets]) {
    assert.ok(!text.includes(secret), `export leaked ${secret}`);
  }
  assert.ok(!text.includes(b.userId), 'another user’s rows must not appear in the export');
  assert.ok(!text.includes(seededB.walletId));

  // The other user's export is theirs alone.
  const resB = await app.request('/api/user-data/export', { headers: { cookie: b.cookie } });
  assert.equal(resB.status, 200);
  const textB = await resB.text();
  const bodyB = JSON.parse(textB) as { tables: Record<string, Array<Record<string, unknown>>> };
  for (const [name, rows] of Object.entries(bodyB.tables)) {
    if (name === 'push_subscription') continue;
    assert.ok(rows.every((row) => row.userId === b.userId));
  }
  assert.ok(!textB.includes(a.userId));
  assert.ok(!textB.includes(seededA.sessionToken));

  // The underlying rows really do exist in every table (including the one kept out of the export).
  for (const table of tableNames) {
    const tableName = table === 'push_subscription' ? 'push_subscription' : table;
    assert.ok(count(app.sqlite, tableName) >= 2, `${table} should hold rows for both users`);
  }
});

test('export endpoints answer 401 without a session (S2)', async () => {
  const { request } = createTestApp();

  for (const path of ['/api/user-data/export', '/api/user-data/export/movements.csv']) {
    const res = await request(path);
    assert.equal(res.status, 401, `${path} requires a session`);
    assert.equal(((await res.json()) as { code: string }).code, 'unauthorized');
  }
});

// The columns kept out of the export on purpose. A column missing from both the export and this list
// fails the test below, so a new column is either exported (round-trip) or excluded by a decision.
const EXCLUDED_COLUMNS: Record<string, string[]> = {
  bank_credential: ['keyCiphertext', 'keyIv'],
  webhook: ['secret'],
  document: ['r2Key'],
  bank_connection: ['sessionId', 'authState'],
};

test('every column of every owned table is exported unless it is a listed secret (S1, S2)', async () => {
  const app = createTestApp();
  const a = await app.signUp('ana@example.com', 'password123', 'Ana');
  await seedUserEverywhere(app, a.userId, 'a');
  const { getTableColumns, getTableName } = await import('drizzle-orm');

  const res = await app.request('/api/user-data/export', { headers: { cookie: a.cookie } });
  const body = (await res.json()) as { tables: Record<string, Array<Record<string, unknown>>> };

  for (const table of guestOwnedTables) {
    const name = getTableName(table);
    // Endpoint and keys are device credentials: the whole table stays out.
    if (name === 'push_subscription') continue;
    const expected = Object.keys(getTableColumns(table))
      .filter((column) => !(EXCLUDED_COLUMNS[name] ?? []).includes(column))
      .sort();
    assert.deepEqual(Object.keys(body.tables[name]![0]!).sort(), expected, `${name} columns`);
  }
});
