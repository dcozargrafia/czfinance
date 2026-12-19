import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  movementOf,
  seedConsent,
  seedProduct,
  seedSettings,
  syncRows,
  transactionsPage,
} from '../../test/bank-sync-provider.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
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

test('a guest past its retention that still has a live session keeps its ledger', async () => {
  const { sqlite, d1 } = openTestDb();
  const now = Date.now();
  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES ('guest-active', 'Guest', 'a@example.test', 0, 1, ?, 1)`,
    )
    .run(now - 30 * DAY_MS);
  sqlite
    .prepare(
      `INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES ('s', ?, 't', 1, 1, 'guest-active')`,
    )
    .run(now + DAY_MS);
  await seedDemo(createDb(d1), 'guest-active', 'en');

  await runScheduled(createDb(d1));

  const kept = sqlite.prepare(`SELECT count(*) AS n FROM user_settings WHERE user_id = 'guest-active'`).get() as {
    n: number;
  };
  assert.equal(kept.n, 1);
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
    const db = createDb(d1);
    const seen = new Set<string>();
    for (const time of [now, now + DAY_MS, now + 2 * DAY_MS, now + 3 * DAY_MS]) {
      mock.timers.setTime(time);
      checked.length = 0;
      queries.mock.resetCalls();
      await runScheduled(db);
      const reads = queries.mock.calls.filter(({ arguments: [sql] }) => sql.startsWith('select'));
      // Seven: the guest cleanup is one db.batch() call, which D1 counts as one query whatever the
      // number of tables it deletes, so the cohorts no longer shrink with guestOwnedTables.
      assert.equal(checked.length, 7);
      assert.equal(reads.length, 1 + checked.length);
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

test('a run with both cohorts full stays inside D1’s 50-query budget (S9)', async () => {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const now = Date.parse('2026-11-29T13:17:00Z');
  const due = shiftDay(todayIn('UTC', new Date(now)), 1);
  // Ten users with a bill and a transfer inside their lead time, an active hook, and a dead device:
  // the new worst case, four queries each.
  for (let index = 0; index < 10; index += 1) {
    const id = `bill-${index}`;
    const run = (sql: string, ...params: (string | number)[]) => app.sqlite.prepare(sql).run(...params);
    run(
      `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, ?, ?, 0, 0, ?, ?)`,
      id,
      id,
      `${id}@example.test`,
      now,
      now,
    );
    run(
      `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at, reminder_lead_days) VALUES (?, 'CO', 'en', ?, 'COP', 1, 3)`,
      id,
      TIMEZONE,
    );
    run(
      `INSERT INTO webhook (id, user_id, url, secret, active, created_at) VALUES (?, ?, 'https://receiver.example.com', 'secret', 1, 1)`,
      `hook-${id}`,
      id,
    );
    run(`INSERT INTO bank (id, user_id, name, created_at) VALUES (?, ?, 'Bank', 1)`, `bank-${id}`, id);
    run(
      `INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES (?, ?, ?, 'Checking', 1)`,
      `account-${id}`,
      id,
      `bank-${id}`,
    );
    run(
      `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES (?, ?, ?, 'checking', 'Card', 'COP', 1)`,
      `product-${id}`,
      id,
      `account-${id}`,
    );
    run(
      `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES (?, ?, ?, 'savings', 'Savings', 'COP', 1)`,
      `savings-${id}`,
      id,
      `account-${id}`,
    );
    run(
      `INSERT INTO card (id, user_id, product_id, kind, name, created_at) VALUES (?, ?, ?, 'credit', 'Visa', 1)`,
      `card-${id}`,
      id,
      `product-${id}`,
    );
    run(
      `INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, 'Food', 'expense', 1)`,
      `category-${id}`,
      id,
    );
    run(
      `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'Gym', 5000000, 'COP', ?, ?, 'monthly', ?, ?, 1, 1)`,
      `due-${id}`,
      id,
      `card-${id}`,
      `category-${id}`,
      due,
      due,
    );
    run(
      `INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'To savings', 2500000, 'COP', ?, ?, 'monthly', ?, ?, 1, 1)`,
      `transfer-${id}`,
      id,
      `product-${id}`,
      `savings-${id}`,
      due,
      due,
    );
    seedPushSubscription(app.sqlite, id, `https://push.example.com/${id}`);
  }
  // Six users with a linked account: more than the bank cohort, so a full cohort runs. The first two
  // consents end inside their last week, so the expiry reminder also has a full cohort.
  const expiryEndpoints: string[] = [];
  for (let index = 0; index < 6; index += 1) {
    const { userId, cookie } = await app.signUp(`saver-${index}@example.com`);
    // A user reaches /accounts through onboarding, so a connection always comes with settings.
    seedSettings(app.sqlite, userId);
    seedProduct(app.sqlite, userId, `product-${userId}`);
    await connectCredentials(app.request, cookie);
    seedConsent(
      app.sqlite,
      userId,
      { id: `connection-${index}`, validUntil: index < 2 ? now + 5 * DAY_MS : undefined },
      [{ hash: `hash-${index}`, uid: `uid-${index}`, productId: `product-${userId}` }],
    );
    if (index < 2)
      expiryEndpoints.push(seedPushSubscription(app.sqlite, userId, `https://push.example.com/expiry-${index}`));
  }
  const fetched: string[] = [];
  let delivered = 0;
  const pushed: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.origin === 'https://push.example.com') {
      // Every device answers gone: each user's delete is one query, whatever kind or device count.
      pushed.push(url.toString());
      return new Response(null, { status: 410 });
    }
    if (url.origin === 'https://api.enablebanking.com') {
      fetched.push(url.pathname);
      return transactionsPage([movementOf()]);
    }
    delivered += 1;
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  const prepare = app.d1.prepare.bind(app.d1);
  const batch = app.d1.batch.bind(app.d1);
  let statements = 0;
  let batches = 0;
  let batched = 0;
  // D1 counts a db.batch() call as one query against the per-invocation limit, however many
  // statements it carries; counting the prepares alone overcounts the guest cleanup batch.
  mock.method(app.d1, 'prepare', (sql: string) => {
    statements += 1;
    return prepare(sql);
  });
  mock.method(app.d1, 'batch', (...args: Parameters<D1Database['batch']>) => {
    batches += 1;
    batched += args[0].length;
    return batch(...args);
  });
  try {
    await runScheduled(app.db, new Date(now), { bankSecret: BANK_KEY, push: vapidConfig() });
    mock.restoreAll();

    assert.equal(delivered, 14, 'both due kinds reach each selected hook');
    assert.equal(pushed.length, 9, 'one push per kind per bill user, plus the two expiry reminders');
    assert.ok(
      expiryEndpoints.every((endpoint) => pushed.includes(endpoint)),
      'both expiring consents are reminded once',
    );
    assert.equal(fetched.length, 4, 'the bank cohort is bounded, and truncated to its size');
    assert.equal(syncRows(app.sqlite).length, 4);
    const devices = (app.sqlite.prepare('SELECT count(*) AS n FROM push_subscription').get() as { n: number }).n;
    assert.equal(devices, 3, 'the seven selected users and both reminded users lost their dead device');
    // 50 in the worst case the constants reserve: one cleanup batch, three cohort reads (bills,
    // expiry, bank), seven due checks at four queries each (scan, hooks+subscriptions batch, dead
    // device delete, both tables' stamp batch), four bank syncs at three, and two expiry reminders
    // at three (subscription read, reminded_for write, dead-device delete). The cleanup batch counts
    // as one query, so the cohorts are independent of the guest tables: 46 shared / 28 + 6 + 12.
    const queries = statements - batched + batches;
    assert.ok(queries <= 50, `the run spent ${queries} queries`);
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
