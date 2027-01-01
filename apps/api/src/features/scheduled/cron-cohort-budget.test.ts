import assert from 'node:assert/strict';
import { test } from 'node:test';
import { todayIn } from '../../shared/dates.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { TIMEZONE } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { shiftDay } = await import('../calendar/calendar-days.ts');
const { guestOwnedTables } = await import('../demo/move-guest-data.ts');

const NOW = Date.parse('2026-11-29T13:17:00Z');

/** Twelve users with a due bill and a push device, so the bill reminder cohort is always full. */
function seedDueBills(sqlite: ReturnType<typeof openTestDb>['sqlite']) {
  const due = shiftDay(todayIn('UTC', new Date(NOW)), 1);
  for (let index = 0; index < 12; index += 1) {
    const id = `bill-${index}`;
    const run = (sql: string, ...params: (string | number)[]) => sqlite.prepare(sql).run(...params);
    run(
      `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, ?, ?, 0, 0, ?, ?)`,
      id,
      id,
      `${id}@example.test`,
      NOW,
      NOW,
    );
    run(
      `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at, reminder_lead_days) VALUES (?, 'CO', 'en', ?, 'COP', 1, 3)`,
      id,
      TIMEZONE,
    );
    seedPushSubscription(sqlite, id, `https://push.example.com/${id}`);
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
}

test('a table added to guestOwnedTables does not shrink the daily cohorts', async () => {
  const { sqlite, d1 } = openTestDb();
  seedDueBills(sqlite);
  const db = createDb(d1);
  const push = vapidConfig();
  const original = globalThis.fetch;
  let delivered = 0;
  globalThis.fetch = (async () => {
    delivered += 1;
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  try {
    const { runScheduled } = await import('./run-scheduled.ts');
    await runScheduled(db, new Date(NOW), { push });
    const baseline = delivered;
    assert.ok(baseline > 0, 'the bill cohort delivered reminders');

    sqlite.prepare(`UPDATE recurring_expense SET push_notified_on = NULL`).run();
    delivered = 0;
    // Duplicate tables in the array grow the cleanup batch without changing what it deletes; the
    // cohorts must stay the same size however many tables join guestOwnedTables.
    const added = 6;
    guestOwnedTables.push(...Array.from({ length: added }, () => guestOwnedTables[0]!));
    try {
      const fresh = new URL('./run-scheduled.ts?extra-tables', import.meta.url).href;
      const { runScheduled: withExtraTables } = (await import(fresh)) as { runScheduled: typeof runScheduled };
      await withExtraTables(db, new Date(NOW), { push });
      assert.equal(delivered, baseline, 'the cohort kept its size with more guest tables');
    } finally {
      guestOwnedTables.splice(-added);
    }
  } finally {
    globalThis.fetch = original;
  }
});
