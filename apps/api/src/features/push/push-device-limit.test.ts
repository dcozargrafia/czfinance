import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { PUSH_DEVICE_LIMIT, savePushSubscription } = await import('./save-push-subscription.ts');

const OTHER_USER = 'user-2';
const keys = { p256dh: 'client-key', auth: 'auth-secret' };
const endpoint = (index: number) => `https://push.example.com/${index}`;

function setup() {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES (?, 'Other', 'other@example.test', 0, 0, 1, 1)`,
    )
    .run(OTHER_USER);
  const insert = sqlite.prepare(
    'INSERT INTO push_subscription (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const endpoints = (userId: string) =>
    (
      sqlite.prepare('SELECT endpoint FROM push_subscription WHERE user_id = ? ORDER BY endpoint').all(userId) as {
        endpoint: string;
      }[]
    ).map((row) => row.endpoint);
  return { sqlite, db: createDb(d1), insert, endpoints };
}

test('a subscription past the limit drops the oldest devices of that user only', async (t) => {
  const { sqlite, db, insert, endpoints } = setup();
  t.after(() => sqlite.close());
  // Eight legacy rows from before the limit, oldest first, and one device of another user.
  for (let index = 0; index < 8; index += 1) insert.run(`sub-${index}`, USER_ID, endpoint(index), 'k', 'a', index + 1);
  insert.run('other-sub', OTHER_USER, 'https://push.example.com/other', 'k', 'a', 1);

  await savePushSubscription(db, USER_ID, { endpoint: endpoint(8), ...keys });

  assert.deepEqual(endpoints(USER_ID), [4, 5, 6, 7, 8].map(endpoint));
  assert.equal(endpoints(USER_ID).length, PUSH_DEVICE_LIMIT);
  assert.deepEqual(endpoints(OTHER_USER), ['https://push.example.com/other']);
});

test('an old device that subscribes again keeps its row inside the limit', async (t) => {
  const { sqlite, db, insert, endpoints } = setup();
  t.after(() => sqlite.close());
  for (let index = 0; index < 7; index += 1) insert.run(`sub-${index}`, USER_ID, endpoint(index), 'k', 'a', index + 1);

  await savePushSubscription(db, USER_ID, { endpoint: endpoint(0), ...keys });

  assert.deepEqual(endpoints(USER_ID), [0, 3, 4, 5, 6].map(endpoint));
  const saved = sqlite.prepare('SELECT p256dh FROM push_subscription WHERE endpoint = ?').get(endpoint(0)) as {
    p256dh: string;
  };
  assert.equal(saved.p256dh, keys.p256dh, 'the keys of the re-subscribed device were updated');
});

test('a user under the limit keeps every device', async (t) => {
  const { sqlite, db, insert, endpoints } = setup();
  t.after(() => sqlite.close());
  for (let index = 0; index < PUSH_DEVICE_LIMIT - 1; index += 1)
    insert.run(`sub-${index}`, USER_ID, endpoint(index), 'k', 'a', index + 1);

  await savePushSubscription(db, USER_ID, { endpoint: endpoint(9), ...keys });

  assert.equal(endpoints(USER_ID).length, PUSH_DEVICE_LIMIT);
});

test('an endpoint another account registered is refused and keeps its owner and keys', async (t) => {
  const { sqlite, db, insert, endpoints } = setup();
  t.after(() => sqlite.close());
  insert.run('other-sub', OTHER_USER, endpoint(0), 'other-key', 'other-auth', 1);

  await assert.rejects(savePushSubscription(db, USER_ID, { endpoint: endpoint(0), ...keys }), {
    code: 'push_subscription_owned',
    status: 409,
  });

  assert.deepEqual(endpoints(OTHER_USER), [endpoint(0)]);
  assert.deepEqual(endpoints(USER_ID), []);
  const row = sqlite.prepare('SELECT p256dh FROM push_subscription WHERE endpoint = ?').get(endpoint(0)) as {
    p256dh: string;
  };
  assert.equal(row.p256dh, 'other-key');
});
