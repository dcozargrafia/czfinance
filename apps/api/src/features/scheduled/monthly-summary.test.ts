import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { DatabaseSync } from 'node:sqlite';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { runScheduled, cohortSizes } = await import('./run-scheduled.ts');

/**
 * The daily run sends each user with a push device one summary of the month before, on day 1 of
 * their own month (#60), and never twice: a claimed month is stamped on `user_settings`.
 */

const DECEMBER_1 = Date.parse('2026-12-01T13:17:00Z');
const DAY_MS = 86_400_000;
const config = vapidConfig();

/** One expense of the seeded card user, on the user's food category. */
function seedExpense(sqlite: DatabaseSync, userId: string, amountCents: number, occurredAt: string) {
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at) VALUES (?, ?, 'expense', ?, 'COP', 'product-1', 'category-1', 'Lunch', ?)`,
    )
    .run(crypto.randomUUID(), userId, amountCents, Date.parse(occurredAt));
}

/** A signed-up user with settings in a timezone, and nothing else. */
function seedUser(sqlite: DatabaseSync, id: string, timezone: string, anonymous = 0) {
  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, ?, ?, 0, ?, 1, 1)`,
    )
    .run(id, id, `${id}@example.test`, anonymous);
  sqlite
    .prepare(
      `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at) VALUES (?, 'CO', 'es', ?, 'COP', 1)`,
    )
    .run(id, timezone);
}

/** Records every push endpoint called, and answers with `status`. */
function deliveries(status = 201) {
  const endpoints: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://push.example.com') throw new Error(`unexpected fetch to ${url.origin}`);
    endpoints.push(url.pathname);
    return new Response(null, { status });
  }) as typeof fetch;
  return { endpoints, restore: () => (globalThis.fetch = original) };
}

const claimOf = (sqlite: DatabaseSync, userId: string) =>
  (
    sqlite.prepare('SELECT monthly_summary_for AS claim FROM user_settings WHERE user_id = ?').get(userId) as {
      claim: string | null;
    }
  ).claim;

test('a user with spending gets one summary of November on December 1, and no second one (#60)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedPushSubscription(sqlite, USER_ID);
  seedExpense(sqlite, USER_ID, 9_200_000, '2026-11-15T17:00:00Z');
  seedExpense(sqlite, USER_ID, 10_000_000, '2026-10-15T17:00:00Z');
  const { endpoints, restore } = deliveries();
  try {
    await runScheduled(createDb(d1), new Date(DECEMBER_1 - DAY_MS), { push: config });
    assert.deepEqual(endpoints, [], 'November 30 in Bogotá is not day 1');

    await runScheduled(createDb(d1), new Date(DECEMBER_1), { push: config });
    assert.deepEqual(endpoints, ['/ana']);
    assert.equal(claimOf(sqlite, USER_ID), '2026-11');

    await runScheduled(createDb(d1), new Date(DECEMBER_1 + DAY_MS), { push: config });
    assert.deepEqual(endpoints, ['/ana'], 'the month is claimed: no second summary');
  } finally {
    restore();
  }
});

test('a month with no spending is claimed and sends nothing (#60)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedPushSubscription(sqlite, USER_ID);
  // October spent, November did not: there is nothing to say about November.
  seedExpense(sqlite, USER_ID, 10_000_000, '2026-10-15T17:00:00Z');
  const { endpoints, restore } = deliveries();
  try {
    await runScheduled(createDb(d1), new Date(DECEMBER_1), { push: config });
    assert.deepEqual(endpoints, []);
    assert.equal(claimOf(sqlite, USER_ID), '2026-11');
  } finally {
    restore();
  }
});

test('day 1 is the user’s own: east of UTC+11 it comes at the run of the last UTC day (#60)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedPushSubscription(sqlite, USER_ID);
  seedExpense(sqlite, USER_ID, 1_000_000, '2026-11-15T17:00:00Z');
  seedUser(sqlite, 'kiwi', 'Pacific/Auckland');
  seedPushSubscription(sqlite, 'kiwi', 'https://push.example.com/kiwi');
  sqlite
    .prepare(
      `INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-kiwi', 'kiwi', 'Café', 'expense', 1)`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at) SELECT 'kiwi-1', 'kiwi', 'expense', 500, 'COP', 'product-1', 'category-kiwi', 'Flat white', ?`,
    )
    .run(Date.parse('2026-11-10T00:00:00Z'));
  const { endpoints, restore } = deliveries();
  try {
    await runScheduled(createDb(d1), new Date(DECEMBER_1 - DAY_MS), { push: config });
    assert.deepEqual(endpoints, ['/kiwi'], 'Auckland is on December 1; Bogotá is still on November 30');
    await runScheduled(createDb(d1), new Date(DECEMBER_1), { push: config });
    assert.deepEqual(endpoints, ['/kiwi', '/ana']);
  } finally {
    restore();
  }
});

test('guests, users without a device and runs without push keys are left out (#60)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedExpense(sqlite, USER_ID, 1_000_000, '2026-11-15T17:00:00Z');
  seedUser(sqlite, 'guest', 'America/Bogota', 1);
  // A session in use keeps the guest past the cleanup that opens the run.
  sqlite
    .prepare(
      `INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES ('s-guest', ?, 't-guest', 1, ?, 'guest')`,
    )
    .run(DECEMBER_1 + 30 * DAY_MS, DECEMBER_1);
  seedPushSubscription(sqlite, 'guest', 'https://push.example.com/guest');
  const { endpoints, restore } = deliveries();
  try {
    await runScheduled(createDb(d1), new Date(DECEMBER_1), { push: config });
    assert.deepEqual(endpoints, []);
    assert.equal(claimOf(sqlite, USER_ID), null, 'a user without a device keeps the month for when they turn push on');
    assert.equal(claimOf(sqlite, 'guest'), null);

    seedPushSubscription(sqlite, USER_ID);
    await runScheduled(createDb(d1), new Date(DECEMBER_1));
    assert.deepEqual(endpoints, [], 'without the VAPID keys nothing is read or claimed');
    assert.equal(claimOf(sqlite, USER_ID), null);
  } finally {
    restore();
  }
});

test('the summary costs its cohort read and two queries a user, three users a run (#60)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const users = ['sum-a', 'sum-b', 'sum-c', 'sum-d'];
  for (const id of users) {
    seedUser(sqlite, id, 'America/Bogota');
    seedPushSubscription(sqlite, id, `https://push.example.com/${id}`);
    sqlite
      .prepare(`INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, 'Food', 'expense', 1)`)
      .run(`category-${id}`, id);
    sqlite
      .prepare(
        `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at) VALUES (?, ?, 'expense', 1000, 'COP', 'product-1', ?, 'Lunch', ?)`,
      )
      .run(`expense-${id}`, id, `category-${id}`, Date.parse('2026-11-15T17:00:00Z'));
  }
  const prepare = d1.prepare.bind(d1);
  const batch = d1.batch.bind(d1);
  let statements = 0;
  let batches = 0;
  let batched = 0;
  mock.method(d1, 'prepare', (sql: string) => {
    statements += 1;
    return prepare(sql);
  });
  mock.method(d1, 'batch', (...args: Parameters<D1Database['batch']>) => {
    batches += 1;
    batched += args[0].length;
    return batch(...args);
  });
  // Every device answers gone, so each user also pays the dead-device delete.
  const { endpoints, restore } = deliveries(410);
  try {
    await runScheduled(createDb(d1), new Date(DECEMBER_1), { push: config });
    mock.restoreAll();
    assert.deepEqual(endpoints, ['/sum-a', '/sum-b', '/sum-c'], 'the cap is three; the fourth waits a day');
    // The cleanup batch and two daily cohort reads, both empty (bank sync is off without its secret),
    // then the summary: its cohort read and two queries for each of its three users (the
    // claim-and-read batch, the dead-device delete).
    assert.equal(statements - batched + batches, 1 + 2 + 1 + 3 * 2);
  } finally {
    mock.restoreAll();
    restore();
  }
});

test('a summary day takes its seven queries from the bill and consent reminders, never more (#60)', () => {
  assert.deepEqual(cohortSizes(false), { reminders: 7, expiry: 2, bank: 4 });
  assert.deepEqual(cohortSizes(true), { reminders: 6, expiry: 1, bank: 4 });
  // The worst case of a summary day: the cleanup batch, four cohort reads, six due checks at four,
  // one consent reminder at three, four bank syncs at three, and three summaries at two.
  const { reminders, expiry, bank } = cohortSizes(true);
  assert.ok(1 + 4 + reminders * 4 + expiry * 3 + bank * 3 + 3 * 2 <= 50);
});
