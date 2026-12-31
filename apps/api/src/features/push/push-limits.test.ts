import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { deliverPushes } = await import('./send-push.ts');
const { pushSubscription } = await import('./push-subscription.schema.ts');

async function setup(t: TestContext, devices: string[]) {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  for (const device of devices) seedPushSubscription(sqlite, USER_ID, `https://push.example.com/${device}`);
  t.mock.method(console, 'error', () => {});
  const db = createDb(d1);
  const subscriptions = await db.select().from(pushSubscription);
  return {
    devices: () => sqlite.prepare('SELECT id FROM push_subscription').all().length,
    deliver: (messages: number) =>
      deliverPushes(db, USER_ID, subscriptions, 'en', vapidConfig(), Array(messages).fill('bill_due')),
  };
}

test('a redirect is a failed push: it is not followed, and the device stays', async (t) => {
  const { devices, deliver } = await setup(t, ['phone']);
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, _init: RequestInit) =>
      new Response(null, { status: 307, headers: { location: 'https://other.example.com/' } }),
  );

  assert.deepEqual((await deliver(1)).outcome, { sent: 0, failed: 1, gone: 0 });
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0]!.arguments[1]!.redirect, 'manual');
  assert.equal(devices(), 1);
});

test('messages stop leaving after 20 seconds, and the answer says how many left', async (t) => {
  const { deliver } = await setup(t, ['phone']);
  t.mock.timers.enable({ apis: ['Date'], now: 1_000 });
  t.mock.method(globalThis, 'fetch', async () => {
    t.mock.timers.setTime(Date.now() + 4_000);
    return new Response(null, { status: 201 });
  });

  assert.deepEqual(await deliver(8), { outcome: { sent: 5, failed: 0, gone: 0 }, attempted: 5 });
});

test('a device that gives no answer is left out of the messages after it, and the others get them all', async (t) => {
  const { devices, deliver } = await setup(t, ['phone', 'silent']);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    calls.push(url);
    if (url.endsWith('/silent')) throw new DOMException('Timed out', 'TimeoutError');
    return new Response(null, { status: 201 });
  });

  assert.deepEqual(await deliver(3), { outcome: { sent: 3, failed: 1, gone: 0 }, attempted: 3 });
  assert.equal(calls.filter((url) => url.endsWith('/silent')).length, 1);
  assert.equal(devices(), 2);
});
