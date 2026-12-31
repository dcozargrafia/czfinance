import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { seedCardUser, TIMEZONE, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { checkDueBills } = await import('./check-due-bills.ts');

/** The clock is the test's own: a call takes the time its stub adds to it, and nothing waits for real. */
const NOW = Date.parse('2026-10-15T15:00:00Z');
const DAY_MS = 86_400_000;
const DUE = '2026-10-17';
const cron = (push: ReturnType<typeof vapidConfig> | null = null) => ({
  timezone: TIMEZONE,
  reminderLeadDays: 3,
  locale: 'en' as const,
  push,
});

beforeEach(() => mock.timers.enable({ apis: ['Date'], now: NOW }));
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

const spend = (ms: number) => mock.timers.setTime(Date.now() + ms);

type Call = { hook: string; deliveryId: string };

/** Stands in for every receiver: `answer` says what one call does to the clock and what it returns. */
function receivers(answer: (call: Call, index: number) => number | Promise<number>) {
  const calls: Call[] = [];
  mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>;
    const call = { hook: new URL(String(input)).hostname.split('.')[0]!, deliveryId: headers['X-DQFinance-Delivery']! };
    calls.push(call);
    return new Response(null, { status: await answer(call, calls.length - 1) });
  });
  return calls;
}

function setup({ hooks, bills }: { hooks: string[]; bills: number }) {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  for (const hook of hooks)
    sqlite
      .prepare(
        `INSERT INTO webhook (id, user_id, url, secret, active, created_at) VALUES (?, ?, ?, 'shhh-secret-value', 1, 1)`,
      )
      .run(hook, USER_ID, `https://${hook}.example.com/hook`);
  for (let index = 0; index < bills; index += 1)
    sqlite
      .prepare(
        `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES (?, ?, 'Gym', 100, 'COP', 'card-1', 'category-1', 'monthly', ?, ?, 1, 1)`,
      )
      .run(`bill-${String(index).padStart(3, '0')}`, USER_ID, DUE, DUE);
  return { sqlite, check: (settings = cron()) => checkDueBills(createDb(d1), USER_ID, settings) };
}

const announced = (sqlite: DatabaseSync) =>
  sqlite
    .prepare('SELECT id FROM recurring_expense WHERE notified_on IS NOT NULL ORDER BY id')
    .all()
    .map(({ id }) => `${String(id)}:${DUE}`);

const idsOf = (calls: Call[]) => calls.map(({ deliveryId }) => deliveryId);

test('a check stops starting calls after 20 seconds, and the next ones announce the rest once', async () => {
  const { sqlite, check } = setup({ hooks: ['slow'], bills: 12 });
  const calls = receivers(() => (spend(4_000), 204));

  assert.equal((await check()).delivered, 5);
  assert.equal(Date.now() - NOW, 20_000);
  assert.deepEqual(announced(sqlite), idsOf(calls).sort());

  await check();
  await check();
  assert.equal(calls.length, 12);
  assert.equal(new Set(idsOf(calls)).size, 12, 'no bill is announced twice');
  assert.equal(announced(sqlite).length, 12);
});

test('a check makes 100 calls at most, however fast the hook answers', async () => {
  const { sqlite, check } = setup({ hooks: ['fast'], bills: 130 });
  const calls = receivers(() => 204);

  assert.equal((await check()).delivered, 100);
  assert.equal(announced(sqlite).length, 100);
  assert.equal((await check()).delivered, 30);
  assert.equal(new Set(idsOf(calls)).size, 130);
});

test('a hook that fails is not called again in that check, and the others get every bill', async () => {
  const { sqlite, check } = setup({ hooks: ['broken', 'healthy'], bills: 4 });
  let broken = true;
  const calls = receivers(({ hook }) => (hook === 'broken' && broken ? 500 : 204));

  const first = await check();
  assert.deepEqual(first.failures, ['https://broken.example.com/hook: the endpoint answered 500']);
  assert.equal(calls.filter(({ hook }) => hook === 'broken').length, 1);
  assert.equal(calls.filter(({ hook }) => hook === 'healthy').length, 4);
  assert.deepEqual(announced(sqlite), [], 'a bill one hook missed is still owed');

  broken = false;
  calls.length = 0;
  await check();
  assert.equal(calls.filter(({ hook }) => hook === 'broken').length, 4);
  assert.equal(announced(sqlite).length, 4);
});

test('hooks that never answer leave time for the ones after them', async () => {
  const silent = Array.from({ length: 6 }, (_, index) => `silent-${index}`);
  const { check } = setup({ hooks: [...silent, 'zeta'], bills: 3 });
  let silentCalls = 0;
  const calls = receivers(({ hook }) => {
    if (hook === 'zeta') return 204;
    // The calls of a group wait together, so five of them spend one time limit.
    if (silentCalls++ % 5 === 0) spend(5_000);
    throw new DOMException('Timed out', 'TimeoutError');
  });

  assert.equal((await check()).delivered, 3);
  assert.equal(calls.length, silent.length + 3);
});

test('a bill the limit cuts between two hooks is still owed, with the same delivery id', async () => {
  const hooks = Array.from({ length: 6 }, (_, index) => `hook-${index}`);
  const { sqlite, check } = setup({ hooks, bills: 1 });
  let slow = true;
  const calls = receivers((_call, index) => {
    if (slow && index === 0) spend(20_000);
    return 204;
  });

  assert.equal((await check()).delivered, 5);
  assert.deepEqual(announced(sqlite), []);

  slow = false;
  assert.equal((await check()).delivered, 6);
  assert.deepEqual(new Set(idsOf(calls)), new Set([`bill-000:${DUE}`]));
  assert.equal(announced(sqlite).length, 1);
});

test('a call out when the limit arrives ends by itself, and its bill is marked by what it answered', async () => {
  for (const answers of [true, false]) {
    const { sqlite, check } = setup({ hooks: ['hook'], bills: 3 });
    // Its own time limit, on the test's clock.
    const limits: AbortController[] = [];
    const timeout = mock.method(AbortSignal, 'timeout', () => {
      const controller = new AbortController();
      limits.push(controller);
      return controller.signal;
    });
    const calls = receivers((_call, index) => {
      if (index === 0) return (spend(19_000), 204);
      spend(5_000);
      if (answers) return 204;
      const { signal } = limits.at(-1)!;
      limits.at(-1)!.abort(new DOMException('Timed out', 'TimeoutError'));
      signal.throwIfAborted();
      return 204;
    });

    const result = await check();
    assert.equal(calls.length, 2, 'nothing starts after the limit');
    assert.equal(result.delivered, answers ? 2 : 1);
    assert.equal(result.failures.length, answers ? 0 : 1);
    assert.deepEqual(announced(sqlite), idsOf(calls.slice(0, answers ? 2 : 1)).sort());
    timeout.mock.restore();
    mock.restoreAll();
  }
});

test('while nothing can be marked, each day starts with another bill', async () => {
  const { check } = setup({ hooks: ['broken', 'slow'], bills: 8 });
  const calls = receivers(({ hook }) => {
    if (hook === 'broken') return 500;
    spend(4_000);
    return 204;
  });

  for (let day = 0; day < 8; day += 1) {
    mock.timers.setTime(NOW + day * DAY_MS);
    await check();
  }
  const reached = new Set(idsOf(calls.filter(({ hook }) => hook === 'slow')));
  assert.equal(reached.size, 8, 'the hook that works hears of every bill');
});

test('the card payment pushes the time limit leaves out are still owed', async () => {
  const { sqlite, check } = setup({ hooks: [], bills: 0 });
  for (let index = 0; index < 7; index += 1)
    sqlite
      .prepare(
        `INSERT INTO card (id, user_id, product_id, kind, name, statement_day, due_day, created_at) VALUES (?, ?, 'product-1', 'credit', 'Visa', 30, 17, 1)`,
      )
      .run(`visa-${index}`, USER_ID);
  seedPushSubscription(sqlite, USER_ID);
  const calls = receivers(() => (spend(4_000), 201));
  const pushed = () => sqlite.prepare('SELECT card_id FROM card_payment_notice WHERE by_push = 1').all().length;
  const settings = cron(vapidConfig());

  assert.equal((await check(settings)).push.sent, 5);
  assert.equal(pushed(), 5);
  assert.equal((await check(settings)).push.sent, 2);
  assert.equal(pushed(), 7);
  assert.equal(calls.length, 7);
});
