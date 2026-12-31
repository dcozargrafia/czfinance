import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  movementOf,
  seedConsent,
  seedProduct,
  syncRows,
  transactionsPage,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';
import { todayIn } from '../../shared/dates.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, TIMEZONE, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { seedDemo } = await import('../demo/seed-demo.ts');
const { shiftDay } = await import('../calendar/calendar-days.ts');
const { runScheduled } = await import('./run-scheduled.ts');

const DAY_MS = 24 * 60 * 60 * 1000;

/** The tables that carry a `user_id`. */
const ownedTables = (sqlite: ReturnType<typeof openTestDb>['sqlite']) =>
  sqlite
    .prepare(
      `SELECT m.name AS name FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'user_id'`,
    )
    .all() as { name: string }[];

test('deleting an expired guest removes every row it owns, and nothing else', async () => {
  const { sqlite, d1 } = openTestDb();
  sqlite.exec('PRAGMA foreign_keys = ON');
  seedCardUser(sqlite);
  const now = Date.now();
  // seedCardUser's user is signed in and old: only the anonymous filter keeps it.
  for (const [id, ageDays] of [
    ['guest-old', 8],
    ['guest-new', 1],
  ] as const) {
    sqlite
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, 'Guest', ?, 0, 1, ?, 1)`,
      )
      .run(id, `${id}@example.test`, now - ageDays * DAY_MS);
    sqlite
      .prepare(`INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, 1, ?, 1, 1, ?)`)
      .run(`session-${id}`, `token-${id}`, id);
    // The ledger a guest finds when it signs in: settings, products, movements, transfers, and more.
    await seedDemo(createDb(d1), id, 'en');
  }
  // What the demo does not write: a pocket inside a product, and a document attached to one (a `restrict`
  // key to the product, so the document must go before it).
  sqlite
    .prepare(
      `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, parent_product_id, created_at) SELECT 'pocket-old', user_id, bank_account_id, type, 'Pocket', currency, id, 1 FROM product WHERE user_id = 'guest-old' AND parent_product_id IS NULL LIMIT 1`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT INTO document (id, user_id, product_id, name, content_type, size_bytes, r2_key, created_at) SELECT 'doc-old', user_id, id, 'Terms', 'application/pdf', 1, 'key-old', 1 FROM product WHERE user_id = 'guest-old' AND parent_product_id IS NULL LIMIT 1`,
    )
    .run();
  const pockets = sqlite.prepare(`SELECT count(*) AS n FROM product WHERE id = 'pocket-old'`).get() as { n: number };
  assert.equal(pockets.n, 1, 'the guest has a pocket to delete');

  await runScheduled(createDb(d1));

  const users = sqlite.prepare(`SELECT id FROM user ORDER BY id`).all() as { id: string }[];
  assert.deepEqual(
    users.map((row) => row.id),
    ['guest-new', USER_ID],
  );
  for (const { name } of ownedTables(sqlite)) {
    const left = sqlite.prepare(`SELECT count(*) AS n FROM "${name}" WHERE user_id = 'guest-old'`).get() as {
      n: number;
    };
    assert.equal(left.n, 0, `${name} still holds rows of the deleted guest`);
  }
  const kept = sqlite.prepare(`SELECT count(*) AS n FROM user_settings WHERE user_id = 'guest-new'`).get() as {
    n: number;
  };
  assert.equal(kept.n, 1);
});

test('a guest past its retention stays while it uses the demo, and goes a week after it stops', async () => {
  const { sqlite, d1 } = openTestDb();
  const now = Date.now();
  // Both sessions are alive for weeks; only how long ago each was renewed tells the guests apart.
  for (const [id, renewedDaysAgo] of [
    ['guest-active', 6],
    ['guest-gone', 8],
  ] as const) {
    sqlite
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, 'Guest', ?, 0, 1, ?, 1)`,
      )
      .run(id, `${id}@example.test`, now - 30 * DAY_MS);
    sqlite
      .prepare(`INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, ?, ?, 1, ?, ?)`)
      .run(id, now + (30 - renewedDaysAgo) * DAY_MS, id, now - renewedDaysAgo * DAY_MS, id);
    await seedDemo(createDb(d1), id, 'en');
  }

  await runScheduled(createDb(d1));

  const kept = sqlite.prepare('SELECT user_id AS id FROM user_settings').all() as { id: string }[];
  assert.deepEqual(
    kept.map(({ id }) => id),
    ['guest-active'],
  );
  const guests = sqlite.prepare('SELECT id FROM user').all() as { id: string }[];
  assert.deepEqual(
    guests.map(({ id }) => id),
    ['guest-active'],
  );
});

test('every table that a user owns cascades from the user row', () => {
  const { sqlite } = openTestDb();
  sqlite.exec('PRAGMA foreign_keys = ON');
  const tables = ownedTables(sqlite);
  assert.ok(tables.length > 0);
  for (const { name } of tables) {
    const key = sqlite
      .prepare(
        `SELECT on_delete AS onDelete FROM pragma_foreign_key_list(?) WHERE "table" = 'user' AND "from" = 'user_id'`,
      )
      .get(name) as { onDelete: string } | undefined;
    assert.equal(key?.onDelete, 'CASCADE', `${name} must reference user with ON DELETE CASCADE`);
  }
});

test('the daily run checks the bills of a user who asked for a reminder and has an active hook', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const url = 'https://receiver.example.com/dqfinance';
  const tomorrow = shiftDay(todayIn(TIMEZONE), 1);
  sqlite
    .prepare(
      `INSERT INTO webhook (id, user_id, url, secret, active, created_at) VALUES ('hook-1', ?, ?, 'shhh-secret', 1, 1)`,
    )
    .run(USER_ID, url);
  sqlite
    .prepare(
      `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES ('bill-1', ?, 'Gym', 5000000, 'COP', 'card-1', 'category-1', 'monthly', ?, ?, 1, 1)`,
    )
    .run(USER_ID, tomorrow, tomorrow);

  const cases = [
    { name: 'a reminder and an active hook', leadDays: 3, hookActive: 1, called: 1 },
    { name: 'no reminder', leadDays: null, hookActive: 1, called: 0 },
    { name: 'a reminder of zero days', leadDays: 0, hookActive: 1, called: 0 },
    { name: 'no active hook', leadDays: 3, hookActive: 0, called: 0 },
  ];
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  try {
    for (const { name, leadDays, hookActive, called } of cases) {
      sqlite.prepare(`UPDATE user_settings SET reminder_lead_days = ?`).run(leadDays);
      sqlite.prepare(`UPDATE webhook SET active = ?`).run(hookActive);
      // A bill announced by an earlier case would not be announced again: each case starts unannounced.
      sqlite.prepare(`UPDATE recurring_expense SET notified_on = NULL`).run();
      calls.length = 0;
      await runScheduled(createDb(d1));
      assert.equal(calls.length, called, name);
      if (called) assert.deepEqual(calls, [url], name);
    }
  } finally {
    globalThis.fetch = original;
  }
});

test('cron rotates a bounded cohort, excludes guests, and reads only bills for zero-due candidates', async () => {
  const { sqlite, d1 } = openTestDb();
  const now = Date.parse('2026-11-29T13:17:00Z');
  mock.timers.enable({ apis: ['Date'], now });
  try {
    const users = Array.from({ length: 12 }, (_, i) => `user-${i}`);
    for (const [i, id] of [...users, 'guest'].entries()) {
      sqlite
        .prepare(
          `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?)`,
        )
        .run(id, id, `${id}@example.test`, i === users.length ? 1 : i === 0 ? null : 0, now, now);
      sqlite
        .prepare(
          `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at, reminder_lead_days) VALUES (?, 'CO', 'en', ?, 'COP', 1, 3)`,
        )
        .run(id, TIMEZONE);
      sqlite
        .prepare(
          `INSERT INTO webhook (id, user_id, url, secret, active, created_at) VALUES (?, ?, 'https://receiver.example.com', 'secret', 1, 1)`,
        )
        .run(`hook-${id}`, id);
    }

    const checked: string[] = [];
    const prepare = d1.prepare.bind(d1);
    const queries = mock.method(d1, 'prepare', (sql: string) => {
      const stmt = prepare(sql);
      if (sql.includes('from "recurring_expense" where') && sql.startsWith('select')) {
        const bind = stmt.bind.bind(stmt);
        mock.method(stmt, 'bind', (...params: unknown[]) => {
          checked.push(String(params[0]));
          return bind(...params);
        });
      }
      return stmt;
    });
    const batches = mock.method(d1, 'batch');
    const db = createDb(d1);
    const seen = new Set<string>();
    for (const time of [now, now + DAY_MS, now + 2 * DAY_MS, now + 3 * DAY_MS]) {
      mock.timers.setTime(time);
      checked.length = 0;
      queries.mock.resetCalls();
      batches.mock.resetCalls();
      await runScheduled(db);
      const reads = queries.mock.calls.filter(({ arguments: [sql] }) => sql.startsWith('select'));
      // Seven: the guest cleanup is one db.batch() call, which D1 counts as one query whatever the
      // number of tables it deletes, so the cohorts no longer shrink with guestOwnedTables.
      assert.equal(checked.length, 7);
      // The cleanup batch reads the guests' file keys, and the job its cohort. Each check scans the due
      // tables and the cards in one db.batch(): two statements, one query.
      assert.equal(reads.length, 2 + 2 * checked.length);
      assert.equal(batches.mock.callCount(), 1 + checked.length, 'the cleanup and one batch per user');
      assert.equal(new Set(checked).size, checked.length);
      for (const id of checked) seen.add(id);
    }
    assert.deepEqual(seen, new Set(users));
  } finally {
    mock.timers.reset();
  }
});

test('the bank step runs only with the instance secret, and syncs a linked account when it has one (S1, S2)', async () => {
  const { db, request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  seedProduct(sqlite, userId, 'product-eur');
  await connectCredentials(request, cookie);
  seedConsent(sqlite, userId, { id: 'connection-1' }, [{ hash: 'hash-a', uid: 'uid-a', productId: 'product-eur' }]);
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return transactionsPage([movementOf()]);
  }) as typeof fetch;
  try {
    await runScheduled(db);
    assert.deepEqual(calls, [], 'without the secret bank sync is off, and nothing is fetched');
    assert.deepEqual(syncRows(sqlite), []);

    await runScheduled(db, undefined, { bankSecret: BANK_KEY });
    assert.deepEqual(calls, [
      'https://api.enablebanking.com/accounts/uid-a/transactions?date_from=' + shiftDay(todayIn('UTC'), -90),
    ]);
    assert.equal(syncRows(sqlite).length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('one user’s bank sync that fails is logged, and the next user still syncs on their turn (S9)', async () => {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const users: string[] = [];
  for (const index of [0, 1]) {
    const { userId, cookie } = await app.signUp(`broken-${index}@example.com`);
    seedProduct(app.sqlite, userId, `product-${userId}`);
    await connectCredentials(app.request, cookie);
    seedConsent(app.sqlite, userId, { id: `connection-${index}` }, [
      { hash: `hash-${index}`, uid: `uid-${index}`, productId: `product-${userId}` },
    ]);
    users.push(userId);
  }
  // The first user's key cannot be opened any more: their sync fails before it reaches the provider.
  app.sqlite.prepare(`UPDATE bank_credential SET key_ciphertext = 'not-a-ciphertext' WHERE user_id = ?`).run(users[0]!);
  const original = globalThis.fetch;
  globalThis.fetch = (async () => transactionsPage([movementOf()])) as typeof fetch;
  const log = mock.method(console, 'error', () => {});
  try {
    // The failure costs a day, never the other user's sync, and the next run still reaches them.
    const day = Date.parse('2026-11-29T13:17:00Z');
    await runScheduled(app.db, new Date(day), { bankSecret: BANK_KEY });
    await runScheduled(app.db, new Date(day + DAY_MS), { bankSecret: BANK_KEY });
    const events = log.mock.calls.map((call) => JSON.parse(String(call.arguments[0])) as Record<string, unknown>);
    mock.restoreAll();

    assert.ok(events.some((event) => event.event === 'scheduled.bank_sync_failed' && event.userId === users[0]));
    assert.deepEqual(
      syncRows(app.sqlite).map((row) => row.user_id),
      [users[1]],
      'the user whose sync threw did not stop the run',
    );
  } finally {
    globalThis.fetch = original;
  }
});
