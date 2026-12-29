import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  movementOf,
  seedConsent,
  seedProduct,
  seedSettings,
  transactionsPage,
} from '../../test/bank-sync-provider.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { createTestApp } from '../../test/app.ts';
import { todayIn } from '../../shared/dates.ts';
import { TIMEZONE } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { shiftDay } = await import('../calendar/calendar-days.ts');
const { runScheduled } = await import('./run-scheduled.ts');

const DAY_MS = 86_400_000;
const NOW = Date.parse('2026-11-29T13:17:00Z');
const HOOK_URL = 'https://receiver.example.com/hook';
const BILL_NAME = 'Gym membership';
const BILL_CENTS = 4_321_987;

/**
 * One run where every job has work: an abandoned guest, a bill due to a user with a hook and a
 * device, a consent inside its last week, and a linked account whose fetch takes two pages. The
 * summary is read from what that run logs (#108).
 */
async function seedEveryJob() {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const run = (sql: string, ...params: (string | number)[]) => app.sqlite.prepare(sql).run(...params);
  const due = shiftDay(todayIn('UTC', new Date(NOW)), 1);

  run(
    `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES ('guest-old', 'Guest', 'guest@example.test', 0, 1, ?, 1)`,
    NOW - 30 * DAY_MS,
  );

  const billUser = 'bill-user';
  run(
    `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, 'Berta', 'berta@example.test', 0, 0, ?, ?)`,
    billUser,
    NOW,
    NOW,
  );
  run(
    `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at, reminder_lead_days) VALUES (?, 'CO', 'en', ?, 'COP', 1, 3)`,
    billUser,
    TIMEZONE,
  );
  run(
    `INSERT INTO webhook (id, user_id, url, secret, active, created_at) VALUES ('hook-1', ?, ?, 'secret', 1, 1)`,
    billUser,
    HOOK_URL,
  );
  run(`INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-1', ?, 'Bank', 1)`, billUser);
  run(
    `INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('account-1', ?, 'bank-1', 'Checking', 1)`,
    billUser,
  );
  run(
    `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES ('product-1', ?, 'account-1', 'checking', 'Card', 'COP', 1)`,
    billUser,
  );
  run(
    `INSERT INTO card (id, user_id, product_id, kind, name, created_at) VALUES ('card-1', ?, 'product-1', 'credit', 'Visa', 1)`,
    billUser,
  );
  run(
    `INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-1', ?, 'Food', 'expense', 1)`,
    billUser,
  );
  run(
    `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES ('due-1', ?, ?, ?, 'COP', 'card-1', 'category-1', 'monthly', ?, ?, 1, 1)`,
    billUser,
    BILL_NAME,
    BILL_CENTS,
    due,
    due,
  );
  const billDevice = seedPushSubscription(app.sqlite, billUser, 'https://push.example.com/bill-device');

  const { userId: saver, cookie } = await app.signUp('saver@example.com');
  seedSettings(app.sqlite, saver);
  seedProduct(app.sqlite, saver, 'product-eur');
  await connectCredentials(app.request, cookie);
  seedConsent(app.sqlite, saver, { id: 'connection-1', validUntil: NOW + 5 * DAY_MS }, [
    { hash: 'hash-a', uid: 'uid-a', productId: 'product-eur' },
  ]);
  const saverDevice = seedPushSubscription(app.sqlite, saver, 'https://push.example.com/saver-device');

  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.origin === 'https://push.example.com') return new Response(null, { status: 201 });
    if (url.origin === 'https://api.enablebanking.com') {
      return url.searchParams.has('continuation_key')
        ? transactionsPage([movementOf({ entry_reference: 'ref-2' })])
        : transactionsPage([movementOf()], 'next-page');
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  return {
    app,
    secrets: [
      billUser,
      saver,
      'guest-old',
      BILL_NAME,
      'Berta',
      'Ana',
      String(BILL_CENTS),
      HOOK_URL,
      billDevice,
      saverDevice,
      'uid-a',
    ],
    restore: () => (globalThis.fetch = original),
  };
}

/** Counts D1 queries the way D1 does: a db.batch() is one, however many statements it carries. */
function countQueries(d1: D1Database) {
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
  return () => statements - batched + batches;
}

test('the summary adds no D1 query to the run (#108)', async () => {
  const { app, restore } = await seedEveryJob();
  const queries = countQueries(app.d1);
  try {
    await runScheduled(app.db, new Date(NOW), { bankSecret: BANK_KEY, push: vapidConfig() });
    // Measured on develop before the summary existed: the cleanup batch, three cohort reads, the due
    // check, the consent reminder and the bank sync, each at the cost the header of run-scheduled.ts
    // plans. A summary that read anything would move it.
    assert.equal(queries(), 12);
  } finally {
    mock.restoreAll();
    restore();
  }
});

/** The summary lines a run logs, parsed, with the console left as it was. */
async function summariesOf(work: () => Promise<void>) {
  const lines: string[] = [];
  mock.method(console, 'log', (line: string) => lines.push(line));
  try {
    await work();
  } finally {
    mock.restoreAll();
  }
  return {
    lines: lines.filter((line) => line.includes('"scheduled.job_summary"')),
    parsed: lines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.event === 'scheduled.job_summary'),
  };
}

test('a run logs one summary per job, with counts and durations only (#108)', async () => {
  const { app, secrets, restore } = await seedEveryJob();
  try {
    const { lines, parsed } = await summariesOf(() =>
      runScheduled(app.db, new Date(NOW), { bankSecret: BANK_KEY, push: vapidConfig() }),
    );

    assert.deepEqual(
      parsed.map((entry) => entry.job),
      ['guest_cleanup', 'due_bills', 'expiry_reminder', 'bank_sync', 'monthly_summary'],
    );
    for (const line of lines) {
      for (const secret of secrets) assert.ok(!line.includes(secret), `a summary leaked ${secret}: ${line}`);
    }
    for (const { level, event, timestamp, job, ...fields } of parsed) {
      assert.equal(level, 'info');
      assert.equal(typeof timestamp, 'string');
      for (const [key, value] of Object.entries(fields))
        assert.ok(['number', 'boolean'].includes(typeof value), `${String(job)}.${key} is not a count or a flag`);
      assert.equal(typeof fields.elapsedMs, 'number');
      assert.equal(fields.failed, false);
    }

    const [cleanup, bills, expiry, bank, monthly] = parsed.map(
      ({ level, event, timestamp, job, elapsedMs, ...rest }) => rest,
    );
    assert.equal(cleanup!.guests, 1);
    assert.ok((cleanup!.rows as number) >= 1);
    assert.deepEqual(bills, {
      cap: 7,
      users: 1,
      failedUsers: 0,
      bills: 1,
      transfers: 0,
      cardPayments: 0,
      webhookCalls: 1,
      webhookFailures: 0,
      pushes: 1,
      pushFailures: 0,
      devicesGone: 0,
      failed: false,
    });
    assert.deepEqual(expiry, {
      enabled: true,
      cap: 2,
      users: 1,
      failedUsers: 0,
      reminded: 1,
      pushes: 1,
      pushFailures: 0,
      devicesGone: 0,
      failed: false,
    });
    assert.deepEqual(bank, {
      enabled: true,
      cap: 4,
      users: 1,
      failedUsers: 0,
      accounts: 1,
      accountFailures: 0,
      pages: 2,
      movements: 2,
      stored: 2,
      failed: false,
    });
    // November 29 is no summary day anywhere on Earth: the job reads nothing and says it is off.
    assert.deepEqual(monthly, {
      enabled: false,
      cap: 3,
      users: 0,
      failedUsers: 0,
      summarized: 0,
      empty: 0,
      pushes: 0,
      pushFailures: 0,
      devicesGone: 0,
      failed: false,
    });
  } finally {
    restore();
  }
});

test('a job that is off still logs its line, so off reads apart from an empty cohort (#108)', async () => {
  const { app, restore } = await seedEveryJob();
  try {
    const { parsed } = await summariesOf(() => runScheduled(app.db, new Date(NOW)));
    const off = parsed.filter((entry) => entry.enabled === false).map((entry) => entry.job);
    assert.deepEqual(off, ['expiry_reminder', 'bank_sync', 'monthly_summary']);
  } finally {
    restore();
  }
});
