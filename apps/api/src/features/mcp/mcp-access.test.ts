import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedAgent, seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getMcpAccess } = await import('./mcp-access.ts');

const AGENT = 'test-client';
const DENIED = { status: 'denied' };
const DISCONNECTED = { status: 'disconnected' };
const granted = (locale: string) => ({ status: 'granted', userId: USER_ID, locale });

test('MCP looks up eligibility, consent and saved locale in one query', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  seedAgent(sqlite);
  sqlite.exec("UPDATE user_settings SET locale = 'es'");
  const prepare = t.mock.method(d1, 'prepare');
  const db = createDb(d1);
  const claims = { sub: USER_ID, azp: AGENT, iat: 100 };

  assert.deepEqual(await getMcpAccess(db, claims), granted('es'));
  assert.equal(prepare.mock.callCount(), 1);
  assert.deepEqual(await getMcpAccess(db, { ...claims, sub: 'missing' }), DENIED);

  sqlite.exec('UPDATE user SET is_anonymous = 1');
  assert.deepEqual(await getMcpAccess(db, claims), DENIED);

  sqlite.exec('UPDATE user SET is_anonymous = NULL; DELETE FROM user_settings');
  assert.deepEqual(await getMcpAccess(db, claims), granted('en'));
  assert.equal(prepare.mock.callCount(), 4);
});

test('MCP needs a consent of that user for that agent, given no later than the token', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  // With milliseconds: the token of the same second has none, and it is not older.
  seedAgent(sqlite, AGENT, 100_900);
  const db = createDb(d1);
  const claims = { sub: USER_ID, azp: AGENT, iat: 100 };

  assert.deepEqual(await getMcpAccess(db, claims), granted('en'));
  assert.deepEqual(await getMcpAccess(db, { ...claims, iat: 99 }), DISCONNECTED);
  assert.deepEqual(await getMcpAccess(db, { ...claims, azp: 'other-agent' }), DISCONNECTED);
  assert.deepEqual(await getMcpAccess(db, { sub: USER_ID, iat: 100 }), DISCONNECTED);
  assert.deepEqual(await getMcpAccess(db, { sub: USER_ID, azp: AGENT }), DISCONNECTED);
  assert.deepEqual(await getMcpAccess(db, { azp: AGENT, iat: 100 }), DISCONNECTED);

  sqlite.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Luis', 'luis@example.com', 1, 1, 1);
    UPDATE oauth_consent SET user_id = 'user-2';
  `);
  assert.deepEqual(await getMcpAccess(db, claims), DISCONNECTED);
});

test('MCP accepts any of several consents for the same agent', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  seedAgent(sqlite, AGENT, 100_000);
  const addConsent = (id: string, createdAt: number) =>
    sqlite
      .prepare(
        `INSERT INTO oauth_consent (id, client_id, user_id, reference_id, scopes, created_at, updated_at) VALUES (?, ?, ?, ?, '[]', ?, ?)`,
      )
      .run(id, AGENT, USER_ID, id, createdAt, createdAt);
  addConsent('a-newer', 900_000);
  addConsent('z-newer', 900_000);
  const db = createDb(d1);

  assert.deepEqual(await getMcpAccess(db, { sub: USER_ID, azp: AGENT, iat: 100 }), granted('en'));
  assert.deepEqual(await getMcpAccess(db, { sub: USER_ID, azp: AGENT, iat: 99 }), DISCONNECTED);
});
