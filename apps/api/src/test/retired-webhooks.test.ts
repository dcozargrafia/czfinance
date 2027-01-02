import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { mock, test } from 'node:test';
import { openTestDb } from './fake-d1.ts';
import { seedPushSubscription, vapidConfig } from './push-provider.ts';
import { seedCardUser, USER_ID } from './seed.ts';
import './ts-imports.ts';

const { createDb } = await import('../db.ts');
const { runScheduled } = await import('../features/scheduled/run-scheduled.ts');

// 18 October in Bogotá. Every card cuts on September 30th and is paid on October 20th, inside three days.
const NOW = new Date('2026-10-18T15:00:00Z');
const DUE = '2026-10-20';

/** One card payment per way it could be announced, and recurring rows with everything that points at them. */
function seedBefore(sqlite: DatabaseSync) {
  seedCardUser(sqlite);
  sqlite.exec(`
    UPDATE user_settings SET reminder_lead_days = 3;
    INSERT INTO webhook (id, user_id, url, secret, active, created_at)
    VALUES ('hook-1', '${USER_ID}', 'https://receiver.example.com', 'secret', 1, 1);
    INSERT INTO card (id, user_id, product_id, kind, name, statement_day, due_day, created_at)
    VALUES ('by-webhook', '${USER_ID}', 'product-1', 'credit', 'Visa', 30, 20, 1),
      ('by-push', '${USER_ID}', 'product-1', 'credit', 'Visa', 30, 20, 1),
      ('by-both', '${USER_ID}', 'product-1', 'credit', 'Visa', 30, 20, 1);
    INSERT INTO card_payment_notice (user_id, card_id, due_on, by_webhook, by_push)
    VALUES ('${USER_ID}', 'by-webhook', '${DUE}', 1, 0), ('${USER_ID}', 'by-push', '${DUE}', 0, 1),
      ('${USER_ID}', 'by-both', '${DUE}', 1, 1);

    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet', '${USER_ID}', 'Cash', 'COP', 1);
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency,
      starts_on, next_due_on, notified_on, push_notified_on, skipped_on, active, created_at)
    VALUES ('bill', '${USER_ID}', 'Gym', 100, 'COP', 'product-1', 'category-1', 'monthly',
      '2026-01-19', '2026-10-19', '2026-10-19', '2026-10-19', '2026-09-19', 1, 1);
    INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_cash_wallet_id,
      frequency, starts_on, next_due_on, notified_on, push_notified_on, converted_from_id, active, created_at)
    VALUES ('standing', '${USER_ID}', 'Cash', 100, 'COP', 'product-1', 'wallet', 'monthly',
      '2026-01-19', '2026-10-19', null, '2026-10-19', 'bill', 1, 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id,
      recurring_expense_id, occurred_at)
    VALUES ('paid', '${USER_ID}', 'expense', 100, 'COP', 'product-1', 'category-1', 'bill', 1);
    INSERT INTO transfer (id, user_id, from_product_id, to_cash_wallet_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, sent_at, received_at, recurring_transfer_id, created_at)
    VALUES ('moved', '${USER_ID}', 'product-1', 'wallet', 100, 'COP', 100, 'COP', 1, 1, 'standing', 1);`);
}

const KEPT = ['recurring_expense', 'recurring_transfer', '"transaction"', 'transfer', 'card', 'user_settings'];
const read = (sqlite: DatabaseSync) =>
  KEPT.map((table) =>
    sqlite
      .prepare(`SELECT * FROM ${table} ORDER BY 1`)
      .all()
      // `refund` came with a later migration, so the rows read before do not have it.
      .map(({ notified_on: _dropped, refund: _later, ...row }) => row),
  );

test('dropping the webhooks loses no row or link, and the daily run pushes only the payment no device heard of (#299)', async (t) => {
  mock.timers.enable({ apis: ['Date'], now: NOW });
  t.after(() => {
    mock.timers.reset();
    mock.restoreAll();
  });
  let before: ReturnType<typeof read> | undefined;
  const { sqlite, d1 } = openTestDb({
    migration: '0046_far_jack_murdock.sql',
    seed: (db) => {
      seedBefore(db);
      before = read(db);
    },
  });
  assert.ok(before, 'the migration was found and seeded');
  assert.deepEqual(read(sqlite), before);
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(), []);
  assert.deepEqual(sqlite.prepare(`SELECT name FROM sqlite_master WHERE name LIKE '%webhook%'`).all(), []);
  const noticed = () =>
    sqlite
      .prepare('SELECT card_id FROM card_payment_notice ORDER BY card_id')
      .all()
      .map((row) => row.card_id);
  assert.deepEqual(noticed(), ['by-both', 'by-push']);

  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls: string[] = [];
  mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(null, { status: 201 });
  });
  const db = createDb(d1);
  const push = vapidConfig();
  await runScheduled(db, NOW, { push });
  assert.deepEqual(calls, [endpoint]);
  assert.deepEqual(noticed(), ['by-both', 'by-push', 'by-webhook']);

  await runScheduled(db, NOW, { push });
  assert.equal(calls.length, 1);
});
