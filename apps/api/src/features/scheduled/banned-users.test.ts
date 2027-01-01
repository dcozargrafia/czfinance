import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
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
import '../../test/ts-imports.ts';

const { runScheduled, cohortSizes } = await import('./run-scheduled.ts');

const DAY_MS = 86_400_000;
/** A day the monthly summary is due, so the run has all of its jobs. */
const NOW = Date.parse('2026-12-01T13:17:00Z');
const push = vapidConfig();

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

type App = ReturnType<typeof createTestApp>;

/** A user with something for every job: a bill due, a consent about to end, a linked account and last month's spending. */
async function seedUser(app: App, name: string) {
  const { userId, cookie } = await app.signUp(`${name}@example.com`);
  seedSettings(app.sqlite, userId);
  const product = `product-${name}`;
  seedProduct(app.sqlite, userId, product);
  await connectCredentials(app.request, cookie);
  seedConsent(app.sqlite, userId, { id: `connection-${name}`, validUntil: NOW + 5 * DAY_MS }, [
    { hash: `hash-${name}`, uid: `uid-${name}`, productId: product },
  ]);
  seedPushSubscription(app.sqlite, userId, `https://push.example.com/${name}`);
  app.sqlite.exec(`
    UPDATE user_settings SET reminder_lead_days = 3 WHERE user_id = '${userId}';
    INSERT INTO webhook (id, user_id, url, secret, active, created_at)
    VALUES ('hook-${name}', '${userId}', 'https://hook.example.com/${name}', 'shhh-secret-value', 1, 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-${name}', '${userId}', 'Food', 'expense', 1);
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('bill-${name}', '${userId}', 'Gym', 100, 'EUR', '${product}', 'category-${name}', 'monthly', '2026-12-02', '2026-12-02', 1, 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at)
    SELECT 'lunch-${name}', '${userId}', 'expense', 1000, primary_currency, '${product}', 'category-${name}', 'Lunch', ${Date.parse('2026-11-10T12:00:00Z')}
    FROM user_settings WHERE user_id = '${userId}';
  `);
  return userId;
}

/** Records who each call of the run is for: the last part of the address, or of the bank account's id. */
function recordCalls() {
  const calls: string[] = [];
  mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    const { hostname, pathname } = new URL(String(input));
    // The sign-ups of the test ask about their password; that is no call of the run.
    if (hostname === 'api.pwnedpasswords.com') return new Response('');
    calls.push(`${hostname.split('.')[0]} ${/(?:uid-)?(\w+)(?:\/transactions)?$/.exec(pathname)![1]}`);
    return hostname === 'api.enablebanking.com'
      ? transactionsPage([movementOf()])
      : new Response(null, { status: 201 });
  });
  return calls;
}

const run = (app: App, now = NOW) => {
  mock.timers.setTime(now);
  return runScheduled(app.db, new Date(now), { bankSecret: BANK_KEY, push });
};

/** The hook, one push for the bill, one for the consent, one for the summary, and the bank. */
const everything = (name: string) => [`api ${name}`, `hook ${name}`, `push ${name}`, `push ${name}`, `push ${name}`];

async function setup() {
  mock.timers.enable({ apis: ['Date'], now: NOW - DAY_MS });
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const ban = (userId: string, expires: number | null = null) =>
    app.sqlite.prepare('UPDATE user SET banned = 1, ban_expires = ? WHERE id = ?').run(expires, userId);
  return { app, ban };
}

test('the daily run does nothing for a banned user, and all of it once the ban is lifted', async () => {
  const { app, ban } = await setup();
  const userId = await seedUser(app, 'ana');
  const calls = recordCalls();
  ban(userId);

  await run(app);
  assert.deepEqual(calls, []);
  assert.deepEqual(syncRows(app.sqlite), []);

  app.sqlite.prepare('UPDATE user SET banned = 0').run();
  await run(app, NOW + DAY_MS);
  assert.deepEqual(calls.sort(), everything('ana'));
  assert.equal(syncRows(app.sqlite).length, 1);
});

test('a ban with an expiry ends by itself, with no sign-in in between', async () => {
  const { app, ban } = await setup();
  const calls = recordCalls();
  ban(await seedUser(app, 'ana'), NOW + 1000);

  await run(app);
  assert.deepEqual(calls, []);

  await run(app, NOW + DAY_MS);
  assert.deepEqual(calls.sort(), everything('ana'));
});

test('a banned user takes nobody’s turn', async () => {
  const { app, ban } = await setup();
  const calls = recordCalls();
  // As many banned users as the largest cohort holds, on both sides of the two others.
  const size = Math.max(...Object.values(cohortSizes(true)));
  const users: string[] = [];
  for (let index = 0; index < size + 2; index += 1) users.push(await seedUser(app, `user${index}`));
  // The cohorts go by user id, so the two who stay are picked from the middle of that order.
  const order = [...users].sort();
  const served = order.slice(size / 2, size / 2 + 2);
  for (const userId of order) if (!served.includes(userId)) ban(userId);

  // The consent reminder serves one user a day here, so two runs reach both.
  await run(app);
  await run(app, NOW + DAY_MS);
  const names = served.map((userId) => `user${users.indexOf(userId)}`);
  assert.deepEqual([...new Set(calls.map((call) => call.split(' ')[1]!))].sort(), [...names].sort());
  for (const name of names) assert.equal(calls.filter((call) => call === `push ${name}`).length, 3);
});
