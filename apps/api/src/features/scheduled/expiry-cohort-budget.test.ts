import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { BANK_KEY, seedConsent, seedSettings } from '../../test/bank-sync-provider.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { createTestApp } from '../../test/app.ts';
import { todayIn } from '../../shared/dates.ts';
import { TIMEZONE } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { shiftDay } = await import('../calendar/calendar-days.ts');
const { runScheduled } = await import('./run-scheduled.ts');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The daily run plans D1's 50 queries in full, and the consent reminder's share used to floor to
 * zero when a table joined the guest cleanup, which switched the reminder off instead of shrinking
 * it. It keeps at least one slot now, at the price of the bank cohort's second account.
 */
test('the consent reminder keeps a slot under a full bill cohort, and a dead endpoint still fits 50 queries (S9)', async () => {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const now = Date.parse('2026-11-29T13:17:00Z');
  const due = shiftDay(todayIn('UTC', new Date(now)), 1);
  // Ten users with a bill inside their lead time and a dead device: the bill cohort full.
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
    seedPushSubscription(app.sqlite, id, `https://push.example.com/${id}`);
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
  }
  // One consent inside its last week whose endpoint answers gone: the reminder spends its reserved
  // third query deleting the dead subscription, so this is the run that could overrun the budget.
  const { userId } = await app.signUp('reminded@example.com');
  seedSettings(app.sqlite, userId);
  seedConsent(app.sqlite, userId, { id: 'connection-expiring', validUntil: now + 5 * DAY_MS }, []);
  const pushEndpoint = seedPushSubscription(app.sqlite, userId);
  const pushed: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.origin === 'https://push.example.com') {
      pushed.push(url.toString());
      return new Response(null, { status: 410 });
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  const prepare = app.d1.prepare.bind(app.d1);
  const batch = app.d1.batch.bind(app.d1);
  let statements = 0;
  let batches = 0;
  let batched = 0;
  // D1 counts a db.batch() call as one query against the per-invocation limit.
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

    // A table added to guestOwnedTables once floored this cohort to zero, which turned the reminder
    // off instead of shrinking it; it keeps at least one slot whatever the budget arithmetic does.
    assert.equal(
      pushed.filter((url) => url === pushEndpoint).length,
      1,
      'the consent reminder kept its slot with the bill cohort full',
    );
    assert.equal(pushed.length, 1 + 7, 'the bill cohort was full');
    const queries = statements - batched + batches;
    assert.ok(queries <= 50, `the run spent ${queries} queries`);
  } finally {
    globalThis.fetch = original;
  }
});
