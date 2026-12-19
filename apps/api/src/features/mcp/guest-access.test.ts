import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getMcpLocale } = await import('./guest-access.ts');

test('MCP looks up eligibility and saved locale in one query', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec("UPDATE user_settings SET locale = 'es'");
  const prepare = t.mock.method(d1, 'prepare');
  const db = createDb(d1);

  assert.equal(await getMcpLocale(db, USER_ID), 'es');
  assert.equal(prepare.mock.callCount(), 1);
  assert.equal(await getMcpLocale(db, 'missing'), null);

  sqlite.exec('UPDATE user SET is_anonymous = 1');
  assert.equal(await getMcpLocale(db, USER_ID), null);

  sqlite.exec('UPDATE user SET is_anonymous = NULL; DELETE FROM user_settings');
  assert.equal(await getMcpLocale(db, USER_ID), 'en');
  assert.equal(prepare.mock.callCount(), 4);
});
