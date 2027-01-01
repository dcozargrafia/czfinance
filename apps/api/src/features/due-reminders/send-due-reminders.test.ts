import assert from 'node:assert/strict';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { sendDueReminders } = await import('./send-due-reminders.ts');

const USER = 'user-1';
const OTHER = 'user-2';
const TIMEZONE = 'America/Bogota';
// 10:00 in Bogotá on 15 October: the run's "today" is 2026-10-15.
const PINNED = '2026-10-15T15:00:00Z';

const pinClock = () => mock.timers.enable({ apis: ['Date'], now: new Date(PINNED) });

const originalFetch = globalThis.fetch;
afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = originalFetch;
});

/** Replaces fetch: the push service answers each call with the status `answer` gives. Returns the endpoints called. */
const stubFetch = (answer: () => number = () => 201) => {
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(null, { status: answer() });
  }) as typeof fetch;
  return calls;
};

/** A user with the ledger a bill needs. Ids carry the user, so two users share one database. */
const seedUser = (sqlite: DatabaseSync, userId: string) => {
  const run = (sql: string, ...params: SQLInputValue[]) => sqlite.prepare(sql).run(...params);
  run(
    `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, ?, ?, 0, 0, 1, 1)`,
    userId,
    userId,
    `${userId}@example.test`,
  );
  run(
    `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at, reminder_lead_days) VALUES (?, 'CO', 'en', ?, 'COP', 1, 3)`,
    userId,
    TIMEZONE,
  );
  run(`INSERT INTO bank (id, user_id, name, created_at) VALUES (?, ?, 'Bank', 1)`, `bank-${userId}`, userId);
  run(
    `INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES (?, ?, ?, 'Checking', 1)`,
    `account-${userId}`,
    userId,
    `bank-${userId}`,
  );
  run(
    `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES (?, ?, ?, 'checking', 'Card', 'COP', 1)`,
    `product-${userId}`,
    userId,
    `account-${userId}`,
  );
  run(
    `INSERT INTO card (id, user_id, product_id, kind, name, created_at) VALUES (?, ?, ?, 'credit', 'Visa', 1)`,
    `card-${userId}`,
    userId,
    `product-${userId}`,
  );
  run(
    `INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, 'Food', 'expense', 1)`,
    `category-${userId}`,
    userId,
  );
};

const addBill = (sqlite: DatabaseSync, id: string, userId: string, nextDueOn: string) =>
  sqlite
    .prepare(
      `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'Gym', 5000000, 'COP', ?, ?, 'monthly', ?, ?, 1, 1)`,
    )
    .run(id, userId, `card-${userId}`, `category-${userId}`, nextDueOn, nextDueOn);

/** A monthly row moving the checking account's money into a savings account, due on `nextDueOn`. */
const addTransfer = (sqlite: DatabaseSync, id: string, userId: string, nextDueOn: string, { active = 1 } = {}) => {
  // The CHECK needs one destination, and a savings product is a distinct row from the origin.
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES (?, ?, ?, 'savings', 'Savings', 'COP', 1)`,
    )
    .run(`savings-${userId}`, userId, `account-${userId}`);
  sqlite
    .prepare(
      `INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'To savings', 2500000, 'COP', ?, ?, 'monthly', ?, ?, ?, 1)`,
    )
    .run(id, userId, `product-${userId}`, `savings-${userId}`, nextDueOn, nextDueOn, active);
};

const stampOf = (sqlite: DatabaseSync, table: 'recurring_expense' | 'recurring_transfer', id: string) =>
  sqlite.prepare(`SELECT push_notified_on AS day FROM ${table} WHERE id = ?`).get(id)!.day;

const settings = (reminderLeadDays: number | null = 3) => ({
  timezone: TIMEZONE,
  reminderLeadDays,
  locale: 'en' as const,
  push: vapidConfig(),
});

const NO_PUSH = { sent: 0, failed: 0, gone: 0 };
const NOTHING = { bills: 0, transfers: 0, cardPayments: 0, push: NO_PUSH };

/** A user with a device, and the run's clock pinned. */
function setup() {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seedUser(sqlite, USER);
  const endpoint = seedPushSubscription(sqlite, USER);
  return { sqlite, d1, db: createDb(d1), endpoint };
}

test('an overdue bill is announced, and a bill past the lead days waits for its window', async () => {
  const { sqlite, db } = setup();
  addBill(sqlite, 'overdue', USER, '2026-10-10'); // fell due before the run reached it
  addBill(sqlite, 'later', USER, '2026-10-19'); // four days out, one past the three-day lead
  const calls = stubFetch();

  assert.deepEqual(await sendDueReminders(db, USER, settings()), {
    ...NOTHING,
    bills: 1,
    push: { ...NO_PUSH, sent: 1 },
  });
  assert.equal(calls.length, 1);
  assert.equal(stampOf(sqlite, 'recurring_expense', 'overdue'), '2026-10-10');
  assert.equal(stampOf(sqlite, 'recurring_expense', 'later'), null);
});

test('a push the service refuses still counts as announced', async () => {
  const { sqlite, db } = setup();
  addBill(sqlite, 'bill-1', USER, '2026-10-17');
  const calls = stubFetch(() => 500);

  assert.deepEqual((await sendDueReminders(db, USER, settings())).push, { ...NO_PUSH, failed: 1 });
  assert.equal(stampOf(sqlite, 'recurring_expense', 'bill-1'), '2026-10-17');
  assert.deepEqual(await sendDueReminders(db, USER, settings()), NOTHING);
  assert.equal(calls.length, 1);
});

test('different due dates are stamped together, after the push', async () => {
  const { sqlite, d1, db } = setup();
  const dates = { first: '2026-10-15', second: '2026-10-16', last: '2026-10-17' };
  for (const [id, dueOn] of Object.entries(dates)) addBill(sqlite, id, USER, dueOn);
  const stamps = () => Object.keys(dates).map((id) => stampOf(sqlite, 'recurring_expense', id));
  const queries = mock.method(d1, 'prepare');
  const seenDuringPush: unknown[][] = [];
  stubFetch(() => (seenDuringPush.push(stamps()), 201));

  await sendDueReminders(db, USER, settings());
  assert.deepEqual(seenDuringPush, [[null, null, null]]);
  assert.deepEqual(stamps(), Object.values(dates));
  assert.equal(queries.mock.calls.filter(({ arguments: [sql] }) => /^\s*update\b/i.test(sql)).length, 1);
});

test("another user's bill is never announced to this user, nor to another user's device", async () => {
  const { sqlite, db } = setup();
  seedUser(sqlite, OTHER);
  const otherEndpoint = seedPushSubscription(sqlite, OTHER, 'https://push.example.com/eva');
  addBill(sqlite, 'bill-other', OTHER, '2026-10-17');
  const calls = stubFetch();

  assert.deepEqual(await sendDueReminders(db, USER, settings()), NOTHING);
  assert.equal(calls.length, 0);
  assert.equal(stampOf(sqlite, 'recurring_expense', 'bill-other'), null);

  // The owner's own run announces the same bill, so the case above does not pass for want of a due bill.
  assert.equal((await sendDueReminders(db, OTHER, settings())).bills, 1);
  assert.deepEqual(calls, [otherEndpoint]);
});

test('with no reminder, or a reminder of zero days, nothing is pushed', async () => {
  const { sqlite, db } = setup();
  addBill(sqlite, 'bill-1', USER, '2026-10-15'); // due today: inside any window a reminder would open
  const calls = stubFetch();

  for (const leadDays of [null, 0])
    assert.deepEqual(await sendDueReminders(db, USER, settings(leadDays)), NOTHING, `lead days ${leadDays}`);
  assert.equal(calls.length, 0);
  assert.equal(stampOf(sqlite, 'recurring_expense', 'bill-1'), null);
});

test('a recurring transfer due inside the lead days is announced once', async () => {
  const { sqlite, db, endpoint } = setup();
  addTransfer(sqlite, 'transfer-1', USER, '2026-10-15'); // due today
  const calls = stubFetch();

  assert.equal((await sendDueReminders(db, USER, settings())).transfers, 1);
  assert.deepEqual(calls, [endpoint]);
  assert.equal(stampOf(sqlite, 'recurring_transfer', 'transfer-1'), '2026-10-15');

  assert.deepEqual(await sendDueReminders(db, USER, settings()), NOTHING);
  assert.equal(calls.length, 1);
});

test('a transfer past the lead days, or an inactive one, is not announced', async () => {
  const { sqlite, db } = setup();
  addTransfer(sqlite, 'later', USER, '2026-10-19'); // four days out, one past the three-day lead
  addTransfer(sqlite, 'paused', USER, '2026-10-15', { active: 0 });
  const calls = stubFetch();

  assert.deepEqual(await sendDueReminders(db, USER, settings()), NOTHING);
  assert.equal(calls.length, 0);
  assert.equal(stampOf(sqlite, 'recurring_transfer', 'later'), null);
  assert.equal(stampOf(sqlite, 'recurring_transfer', 'paused'), null);
});

test('a bill moved to an earlier date while the push ran is still owed that date', async () => {
  const { sqlite, db } = setup();
  addBill(sqlite, 'bill-1', USER, '2026-10-17');
  const calls = stubFetch(() => {
    if (calls.length === 1) sqlite.exec("UPDATE recurring_expense SET next_due_on = '2026-10-16'");
    return 201;
  });

  await sendDueReminders(db, USER, settings());
  assert.equal(stampOf(sqlite, 'recurring_expense', 'bill-1'), null);
  await sendDueReminders(db, USER, settings());
  await sendDueReminders(db, USER, settings());
  assert.equal(calls.length, 2);
  assert.equal(stampOf(sqlite, 'recurring_expense', 'bill-1'), '2026-10-16');
});
