import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from './fake-d1.ts';
import { seedPushSubscription, vapidConfig } from './push-provider.ts';
import { seedCardUser, TIMEZONE, USER_ID } from './seed.ts';
import './ts-imports.ts';

const { createDb } = await import('../db.ts');
const { checkDueBills } = await import('../features/webhooks/check-due-bills.ts');
const { shiftDay } = await import('../features/calendar/calendar-days.ts');
const { todayIn } = await import('../shared/dates.ts');
const { runScheduled } = await import('../features/scheduled/run-scheduled.ts');

const SECRET = 'shhh-secret-value';
const HOOK = 'https://hook-a.example.com/dqfinance';
const PINNED = '2026-10-15T15:00:00Z';

const pinClock = (now = PINNED) => mock.timers.enable({ apis: ['Date'], now: new Date(now) });
const originalFetch = globalThis.fetch;
afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = originalFetch;
});

type Call = { url: string; init: RequestInit };
const stubFetch = (answer: (url: string) => number = () => 204) => {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return new Response(null, { status: answer(String(input)) });
  }) as typeof fetch;
  return calls;
};

const cron = (push = vapidConfig()) => ({ timezone: TIMEZONE, reminderLeadDays: 3, locale: 'en' as const, push });

const seed = (sqlite: DatabaseSync, leadDays: number | null = 3) => {
  seedCardUser(sqlite);
  sqlite.prepare('UPDATE user_settings SET reminder_lead_days = ? WHERE user_id = ?').run(leadDays, USER_ID);
};

const addHook = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(`INSERT INTO webhook (id, user_id, url, secret, active, created_at) VALUES ('hook-1', ?, ?, ?, 1, 1)`)
    .run(USER_ID, HOOK, SECRET);

const addBill = (sqlite: DatabaseSync, id: string, nextDueOn: string) =>
  sqlite
    .prepare(
      `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'Gym', 5000000, 'COP', 'card-1', 'category-1', 'monthly', ?, ?, 1, 1)`,
    )
    .run(id, USER_ID, nextDueOn, nextDueOn);

const addTransfer = (sqlite: DatabaseSync, id: string, nextDueOn: string) => {
  sqlite
    .prepare(
      `INSERT OR IGNORE INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES ('savings-1', ?, 'account-1', 'savings', 'Savings', 'COP', 1)`,
    )
    .run(USER_ID);
  sqlite
    .prepare(
      `INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'To savings', 2500000, 'COP', 'product-1', 'savings-1', 'monthly', ?, ?, 1, 1)`,
    )
    .run(id, USER_ID, nextDueOn, nextDueOn);
};

const stamp = (sqlite: DatabaseSync, table: string, column: string, id: string) =>
  (
    sqlite.prepare(`SELECT ${column} AS stamp FROM ${table} WHERE id = ?`).get(id) as {
      stamp: string | null;
    }
  ).stamp;

const billStamp = (sqlite: DatabaseSync, column: string, id: string) => stamp(sqlite, 'recurring_expense', column, id);
const transferStamp = (sqlite: DatabaseSync, column: string, id: string) =>
  stamp(sqlite, 'recurring_transfer', column, id);

test('a user with notifications on and no webhook gets one push per due date, and none on the next run (S2, S3)', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  addBill(sqlite, 'bill-1', '2026-10-17');
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls = stubFetch();
  const db = createDb(d1);
  const options = cron();

  await checkDueBills(db, USER_ID, options);
  assert.deepEqual(
    calls.map((call) => call.url),
    [endpoint],
  );
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), '2026-10-17');
  assert.equal(billStamp(sqlite, 'notified_on', 'bill-1'), null);

  calls.length = 0;
  const second = await checkDueBills(db, USER_ID, options);
  assert.equal(calls.length, 0);
  assert.equal(second.delivered, 0);
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), '2026-10-17');
});

test('a user with a webhook still gets the webhook on the cron, alongside a push when it has a device', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  addHook(sqlite);
  addBill(sqlite, 'bill-1', '2026-10-17');
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls = stubFetch();

  const result = await checkDueBills(createDb(d1), USER_ID, cron());

  assert.equal(result.delivered, 1);
  assert.deepEqual(calls.map((call) => call.url).sort(), [HOOK, endpoint].sort());
  assert.equal(billStamp(sqlite, 'notified_on', 'bill-1'), '2026-10-17');
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), '2026-10-17');
});

test('one push per kind covers every due row of that kind', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  addBill(sqlite, 'bill-a', '2026-10-15');
  addBill(sqlite, 'bill-b', '2026-10-17');
  addTransfer(sqlite, 'transfer-a', '2026-10-15');
  addTransfer(sqlite, 'transfer-b', '2026-10-17');
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls = stubFetch();

  const result = await checkDueBills(createDb(d1), USER_ID, cron());

  // Two kinds, not one push per due row: one bill_due notification and one recurring_transfer_due.
  assert.deepEqual(
    calls.map((call) => call.url),
    [endpoint, endpoint],
  );
  assert.equal(result.bills, 2);
  assert.equal(result.transfers, 2);
  assert.deepEqual(
    ['bill-a', 'bill-b'].map((id) => billStamp(sqlite, 'push_notified_on', id)),
    ['2026-10-15', '2026-10-17'],
  );
  assert.deepEqual(
    ['transfer-a', 'transfer-b'].map((id) => transferStamp(sqlite, 'push_notified_on', id)),
    ['2026-10-15', '2026-10-17'],
  );
});

test('opening the app does not silence the cron push for the same due date', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  addHook(sqlite);
  addBill(sqlite, 'bill-1', '2026-10-17');
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls = stubFetch();
  const db = createDb(d1);
  const seen: string[] = [];
  const prepare = d1.prepare.bind(d1);
  mock.method(d1, 'prepare', (sql: string) => {
    seen.push(sql);
    return prepare(sql);
  });

  await checkDueBills(db, USER_ID);
  assert.deepEqual(
    calls.map((call) => call.url),
    [HOOK],
  );
  assert.equal(billStamp(sqlite, 'notified_on', 'bill-1'), '2026-10-17');
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), null);
  assert.ok(
    seen.filter((sql) => /^\s*select\b/i.test(sql)).every((sql) => !sql.includes('push_subscription')),
    'the HTTP path never reads subscriptions',
  );

  calls.length = 0;
  const pushed = await checkDueBills(db, USER_ID, cron());
  assert.deepEqual(
    calls.map((call) => call.url),
    [endpoint],
    'the cron still pushes, and the webhook is not repeated',
  );
  assert.equal(pushed.delivered, 0);
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), '2026-10-17');
});

test('a device that answers gone is deleted, and the due date is still stamped', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  addBill(sqlite, 'bill-1', '2026-10-17');
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls = stubFetch(() => 410);

  await checkDueBills(createDb(d1), USER_ID, cron());

  assert.deepEqual(
    calls.map((call) => call.url),
    [endpoint],
  );
  const left = (sqlite.prepare('SELECT count(*) AS n FROM push_subscription').get() as { n: number }).n;
  assert.equal(left, 0);
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), '2026-10-17');
});

test('with no device nothing is stamped, so the push is still owed once one is added', async () => {
  pinClock();
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  addHook(sqlite);
  addBill(sqlite, 'bill-1', '2026-10-17');
  const calls = stubFetch();
  const db = createDb(d1);
  const options = cron();

  const first = await checkDueBills(db, USER_ID, options);
  assert.deepEqual(
    calls.map((call) => call.url),
    [HOOK],
  );
  assert.equal(first.delivered, 1);
  assert.equal(billStamp(sqlite, 'notified_on', 'bill-1'), '2026-10-17');
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), null);

  const endpoint = seedPushSubscription(sqlite, USER_ID);
  calls.length = 0;
  const second = await checkDueBills(db, USER_ID, options);
  assert.deepEqual(
    calls.map((call) => call.url),
    [endpoint],
  );
  assert.equal(second.delivered, 0);
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), '2026-10-17');
});

test('the daily run pushes a due bill and transfer to a user with notifications on and no webhook', async () => {
  const now = Date.parse('2026-11-29T13:17:00Z');
  pinClock(new Date(now).toISOString());
  const due = shiftDay(todayIn(TIMEZONE, new Date(now)), 1);
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  addBill(sqlite, 'bill-1', due);
  addTransfer(sqlite, 'transfer-1', due);
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls = stubFetch();
  const db = createDb(d1);
  const push = vapidConfig();

  await runScheduled(db, new Date(now), { push });
  assert.deepEqual(
    calls.map((call) => call.url),
    [endpoint, endpoint],
  );
  assert.equal(billStamp(sqlite, 'push_notified_on', 'bill-1'), due);
  assert.equal(transferStamp(sqlite, 'push_notified_on', 'transfer-1'), due);
  assert.equal(billStamp(sqlite, 'notified_on', 'bill-1'), null);

  calls.length = 0;
  await runScheduled(db, new Date(now), { push });
  assert.equal(calls.length, 0);
});
