import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { seedDemo } = await import('../demo/seed-demo.ts');
const { runScheduled } = await import('./run-scheduled.ts');

const DAY_MS = 24 * 60 * 60 * 1000;

/** The tables that carry a `user_id`. */
const ownedTables = (sqlite: ReturnType<typeof openTestDb>['sqlite']) =>
  sqlite
    .prepare(
      `SELECT m.name AS name FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' AND c.name = 'user_id'`,
    )
    .all() as { name: string }[];

test('the guest cleanup removes the abandoned guest’s auth rows too and leaves a real user untouched', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const now = Date.now();
  const sessionExpiry = now + DAY_MS;
  sqlite
    .prepare(
      `INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES ('session-real', ?, 'token-real', 1, 1, ?)`,
    )
    .run(sessionExpiry, USER_ID);
  sqlite
    .prepare(
      `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES ('account-real', 'credential', 'credential', ?, 1, 1)`,
    )
    .run(USER_ID);
  sqlite
    .prepare(`INSERT INTO verification (id, identifier, value, expires_at) VALUES ('verification-real', 'reset', ?, ?)`)
    .run(USER_ID, sessionExpiry);

  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES ('guest-old', 'Guest', 'guest-old@example.test', 0, 1, ?, 1)`,
    )
    .run(now - 8 * DAY_MS);
  sqlite
    .prepare(
      `INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES ('session-guest', 1, 'token-guest', 1, 1, 'guest-old')`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES ('account-guest', 'credential', 'credential', 'guest-old', 1, 1)`,
    )
    .run();
  sqlite
    .prepare(
      `INSERT INTO verification (id, identifier, value, expires_at) VALUES ('verification-guest', 'reset', 'guest-old', 1)`,
    )
    .run();
  await seedDemo(createDb(d1), 'guest-old', 'en');
  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, is_anonymous, created_at, updated_at) VALUES ('guest-live', 'Guest', 'guest-live@example.test', 0, 1, ?, 1)`,
    )
    .run(now);
  await seedDemo(createDb(d1), 'guest-live', 'en');

  const owned = ownedTables(sqlite).map(({ name }) => name);
  const snapshots = (owner: string) =>
    new Map<string, number>([
      ...owned.map(
        (name) =>
          [
            name,
            (sqlite.prepare(`SELECT count(*) AS n FROM "${name}" WHERE user_id = ?`).get(owner) as { n: number }).n,
          ] as const,
      ),
      [
        'verification',
        (sqlite.prepare(`SELECT count(*) AS n FROM verification WHERE value = ?`).get(owner) as { n: number }).n,
      ] as const,
    ]);
  const realBefore = snapshots(USER_ID);
  const liveBefore = snapshots('guest-live');
  assert.equal(realBefore.get('session'), 1);
  assert.equal(realBefore.get('verification'), 1);

  await runScheduled(createDb(d1));

  const abandonedUser = sqlite.prepare(`SELECT count(*) AS n FROM user WHERE id = 'guest-old'`).get() as { n: number };
  assert.equal(abandonedUser.n, 0);
  for (const { name } of ownedTables(sqlite)) {
    const left = sqlite.prepare(`SELECT count(*) AS n FROM "${name}" WHERE user_id = 'guest-old'`).get() as {
      n: number;
    };
    assert.equal(left.n, 0, `${name} still holds rows of the abandoned guest`);
  }
  const guestVerification = sqlite
    .prepare(`SELECT count(*) AS n FROM verification WHERE value = 'guest-old'`)
    .get() as { n: number };
  assert.equal(guestVerification.n, 0, 'the abandoned guest’s verification token is gone');
  assert.deepEqual(snapshots(USER_ID), realBefore, 'the real user’s rows, auth rows included, are untouched');
  assert.deepEqual(snapshots('guest-live'), liveBefore, 'the live guest’s ledger is untouched');
});
