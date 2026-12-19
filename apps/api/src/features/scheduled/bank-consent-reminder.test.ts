import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seedConsent } from '../../test/bank-sync-provider.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { runScheduled } = await import('./run-scheduled.ts');

const DAY_MS = 86_400_000;
const NOW = Date.parse('2026-12-20T13:17:00Z');
const config = vapidConfig();

/**
 * The daily run reminds a user whose consent ends inside its last week (S9, design "Expiry"), so
 * they reconnect before the consent dies: once per expiry, and only to a user who receives push.
 */

/** Records the pushes delivered, and refuses anything that is not the push endpoint. */
function deliveries() {
  const endpoints: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://push.example.com') throw new Error(`unexpected fetch to ${url.origin}`);
    endpoints.push(url.pathname);
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  return { endpoints, restore: () => (globalThis.fetch = original) };
}

const remindedFor = (sqlite: ReturnType<typeof openTestDb>['sqlite'], connectionId = 'connection-1') =>
  (
    sqlite.prepare('SELECT reminded_for AS remindedFor FROM bank_connection WHERE id = ?').get(connectionId) as {
      remindedFor: number | null;
    }
  ).remindedFor;

test('a consent inside its last week is announced once, and never twice for the same expiry (S9)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const validUntil = NOW + 3 * DAY_MS;
  seedConsent(sqlite, USER_ID, { id: 'connection-1', validUntil }, []);
  seedPushSubscription(sqlite, USER_ID);
  const push = deliveries();
  try {
    await runScheduled(createDb(d1), new Date(NOW), { push: config });
    assert.deepEqual(push.endpoints, ['/ana']);
    assert.equal(remindedFor(sqlite), validUntil);

    // A day later the consent is still inside the window: that expiry was already announced.
    await runScheduled(createDb(d1), new Date(NOW + DAY_MS), { push: config });
    assert.deepEqual(push.endpoints, ['/ana'], 'the same expiry is announced only once');
  } finally {
    push.restore();
  }
});

test('a consent further away than a week is not announced yet', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedConsent(sqlite, USER_ID, { id: 'connection-1', validUntil: NOW + 30 * DAY_MS }, []);
  seedPushSubscription(sqlite, USER_ID);
  const push = deliveries();
  try {
    await runScheduled(createDb(d1), new Date(NOW), { push: config });
    assert.deepEqual(push.endpoints, []);
    assert.equal(remindedFor(sqlite), null);
  } finally {
    push.restore();
  }
});

test('a user with push off is skipped, and the reminder is not spent (S1)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedConsent(sqlite, USER_ID, { id: 'connection-1', validUntil: NOW + 3 * DAY_MS }, []);
  const push = deliveries();
  try {
    await runScheduled(createDb(d1), new Date(NOW), { push: config });
    assert.deepEqual(push.endpoints, [], 'a user without a subscription receives nothing');
    assert.equal(remindedFor(sqlite), null, 'and the reminder is still owed');

    // The same run on an instance without push keys announces nothing either.
    seedPushSubscription(sqlite, USER_ID);
    await runScheduled(createDb(d1), new Date(NOW));
    assert.deepEqual(push.endpoints, [], 'without the keys no push leaves the Worker');
    assert.equal(remindedFor(sqlite), null);

    // Once the user subscribes, the same consent is still announced.
    await runScheduled(createDb(d1), new Date(NOW), { push: config });
    assert.deepEqual(push.endpoints, ['/ana']);
  } finally {
    push.restore();
  }
});

test('an expired consent is not announced: there is nothing left to reconnect before', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  seedConsent(sqlite, USER_ID, { id: 'connection-1', validUntil: NOW - DAY_MS }, []);
  seedConsent(sqlite, USER_ID, { id: 'connection-2', validUntil: NOW + 3 * DAY_MS, status: 'expired' }, []);
  seedPushSubscription(sqlite, USER_ID);
  const push = deliveries();
  try {
    await runScheduled(createDb(d1), new Date(NOW), { push: config });
    assert.deepEqual(push.endpoints, []);
    assert.equal(remindedFor(sqlite, 'connection-1'), null);
    assert.equal(remindedFor(sqlite, 'connection-2'), null);
  } finally {
    push.restore();
  }
});
