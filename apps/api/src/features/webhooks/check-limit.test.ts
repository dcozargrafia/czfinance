import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { TIMEZONE } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { shiftDay } = await import('../calendar/calendar-days.ts');
const { todayIn } = await import('../../shared/dates.ts');
const { runScheduled } = await import('../scheduled/run-scheduled.ts');

const HOUR_MS = 60 * 60 * 1000;
const RECEIVER = 'https://receiver.example.com/';

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

/** A user with an active hook that answers `status`, and one bill due tomorrow. */
async function setup(status: number) {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-15T15:00:00Z') });
  const app = createTestApp();
  const addUser = async (email: string) => {
    const { userId, cookie } = await app.signUp(email);
    const due = shiftDay(todayIn(TIMEZONE), 1);
    app.sqlite.exec(`
      INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at, reminder_lead_days)
      VALUES ('${userId}', 'CO', 'en', '${TIMEZONE}', 'COP', 1, 3);
      INSERT INTO webhook (id, user_id, url, secret, active, created_at)
      VALUES ('hook-${userId}', '${userId}', '${RECEIVER}${userId}', 'shhh-secret-value', 1, 1);
      INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet-${userId}', '${userId}', 'Cash', 'COP', 1);
      INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-${userId}', '${userId}', 'Food', 'expense', 1);
      INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, cash_wallet_id, category_id, frequency, starts_on, next_due_on, active, created_at)
      VALUES ('bill-${userId}', '${userId}', 'Gym', 100, 'COP', 'wallet-${userId}', 'category-${userId}', 'monthly', '${due}', '${due}', 1, 1);
    `);
    return () =>
      app.request('/api/webhooks/check', { method: 'POST', headers: { cookie, origin: 'https://app.test' } });
  };
  const check = await addUser('ana@example.com');
  const fetch = mock.method(globalThis, 'fetch', async (_url: string | URL) => new Response(null, { status }));
  const calls = () => fetch.mock.calls.filter(({ arguments: [url] }) => String(url).startsWith(RECEIVER)).length;
  return { app, check, addUser, calls };
}

test('a user may ask for five checks an hour that call a hook, however many go at once', async () => {
  const { app, check, addUser, calls } = await setup(500);

  const answers = await Promise.all(Array.from({ length: 8 }, () => check()));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 200, 200, 200, 200, 429, 429, 429]);
  assert.equal(calls(), 5);
  const refused = answers.find(({ status }) => status === 429)!;
  assert.equal(((await refused.json()) as { code: string }).code, 'rate_limited');

  const other = await addUser('luis@example.com');
  assert.equal((await other()).status, 200, 'each user has their own count');
  await runScheduled(app.db);
  assert.equal(calls(), 8, 'the daily run is not counted');

  mock.timers.setTime(Date.now() + HOUR_MS);
  assert.equal((await check()).status, 200);
});

test('a check with nothing to announce is not counted', async () => {
  const { app, check, calls } = await setup(204);

  for (let opened = 0; opened < 20; opened += 1) assert.equal((await check()).status, 200);
  assert.equal(calls(), 1, 'the bill was announced once');

  app.sqlite.exec('UPDATE recurring_expense SET notified_on = NULL');
  assert.equal((await check()).status, 200);
  assert.equal(calls(), 2);
});
