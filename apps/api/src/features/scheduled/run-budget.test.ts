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
import { createTestApp } from '../../test/app.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { todayIn } from '../../shared/dates.ts';
import { TIMEZONE } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { shiftDay } = await import('../calendar/calendar-days.ts');
const { runScheduled } = await import('./run-scheduled.ts');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Seeds every daily cohort past its size, every device dead, and runs the cron once at `now`:
 * the run that could overrun D1's 50 queries. Returns what it did and the queries it spent.
 */
async function fullRun(now: number) {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const due = shiftDay(todayIn('UTC', new Date(now)), 1);
  // Ten users with a bill, a transfer and a card payment inside their lead time, an active hook, and a dead device:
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
      `INSERT INTO card (id, user_id, product_id, kind, name, statement_day, due_day, created_at) VALUES (?, ?, ?, 'credit', 'Visa', 15, 1, 1)`,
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
    // November spent, so a summary day finds something to say and pays the dead-device delete.
    run(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, card_id, category_id, title, occurred_at) VALUES (?, ?, 'expense', 120000, 'COP', ?, ?, 'Lunch', ?)`,
      `expense-${id}`,
      id,
      `card-${id}`,
      `category-${id}`,
      Date.parse('2026-11-15T17:00:00Z'),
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
    const devices = (app.sqlite.prepare('SELECT count(*) AS n FROM push_subscription').get() as { n: number }).n;
    return {
      delivered,
      pushed,
      expiryEndpoints,
      fetched,
      synced: syncRows(app.sqlite).length,
      devices,
      queries: statements - batched + batches,
    };
  } finally {
    mock.restoreAll();
    globalThis.fetch = original;
  }
}

test('a run with every cohort full stays inside D1’s 50-query budget (S9)', async () => {
  const run = await fullRun(Date.parse('2026-11-29T13:17:00Z'));
  assert.equal(run.delivered, 21, 'the bill, the transfer and the card payment reach each selected hook');
  assert.equal(run.pushed.length, 9, 'one push per kind per bill user, plus the two expiry reminders');
  assert.ok(
    run.expiryEndpoints.every((endpoint) => run.pushed.includes(endpoint)),
    'both expiring consents are reminded once',
  );
  assert.equal(run.fetched.length, 4, 'the bank cohort is bounded, and truncated to its size');
  assert.equal(run.synced, 4);
  assert.equal(run.devices, 3, 'the seven selected users and both reminded users lost their dead device');
  // 50 in the worst case the constants reserve: one cleanup batch, three cohort reads (bills,
  // expiry, bank), seven due checks at four queries each (scan batch, hooks+subscriptions batch,
  // dead device delete, stamp batch), four bank syncs at three, and two expiry reminders
  // at three (subscription read, reminded_for write, dead-device delete). The cleanup batch counts
  // as one query, so the cohorts are independent of the guest tables: 46 shared / 28 + 6 + 12.
  assert.ok(run.queries <= 50, `the run spent ${run.queries} queries`);
});

test('a summary day with every cohort full stays inside D1’s 50-query budget too (#60)', async () => {
  const run = await fullRun(Date.parse('2026-12-01T13:17:00Z'));
  assert.equal(run.delivered, 18, 'the bill cohort gave up one user to the summary');
  assert.equal(run.fetched.length, 4, 'the bank cohort keeps its four');
  // Six bill users (a dead device is dropped after its first kind), one expiry reminder, and two or
  // three summaries: the saver whose consent waits for tomorrow keeps a device and spent nothing,
  // and its random id decides whether it takes a summary slot (one query, no push).
  assert.ok(run.pushed.length >= 6 + 1 + 2, `${run.pushed.length} pushes`);
  // The worst case: the cleanup batch, four cohort reads, six due checks at four, one expiry
  // reminder at three, four bank syncs at three, and three summaries at two (the claim-and-read
  // batch, the dead-device delete): 1 + 4 + 24 + 3 + 12 + 6 = 50.
  assert.ok(run.queries <= 50, `the run spent ${run.queries} queries`);
});
