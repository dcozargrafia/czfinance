import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/d1';
import { openTestDb } from '../../test/fake-d1.ts';
import * as authSchema from '../auth/auth.schema.ts';
import { getInstanceSettings, updateInstanceSettings } from './admin-settings.ts';
import * as adminSchema from './admin.schema.ts';
import { checkNeedsSetup, createDbAuthAccess } from './auth-access.ts';
import { createInvite, listInvites, revokeInvite } from './invites.ts';

const schema = { ...authSchema, ...adminSchema };

function testDb() {
  const { sqlite, d1 } = openTestDb();
  const db = drizzle(d1, { schema }) as unknown as Parameters<typeof getInstanceSettings>[0];
  const insertUser = (
    id: string,
    email: string,
    opts: { role?: string | null; isAnonymous?: number; banned?: number } = {},
  ) => {
    sqlite
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, is_anonymous, role, banned, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, 1, 1)`,
      )
      .run(id, id, email, opts.isAnonymous ?? 0, opts.role ?? 'user', opts.banned ?? 0);
  };
  return { sqlite, db, insertUser };
}

test('instance settings default cleanly and persist updates', async () => {
  const { db } = testDb();

  assert.deepEqual(await getInstanceSettings(db, {}), {
    registrationMode: 'open',
    demoEnabled: true,
    envInviteCodeConfigured: false,
    emailConfigured: false,
  });

  assert.deepEqual(await getInstanceSettings(db, { SIGNUP_INVITE_CODE: 'secret' }), {
    registrationMode: 'invite_only',
    demoEnabled: true,
    envInviteCodeConfigured: true,
    emailConfigured: false,
  });

  const updated = await updateInstanceSettings(
    db,
    { SIGNUP_INVITE_CODE: 'secret' },
    {
      registrationMode: 'closed',
      demoEnabled: false,
    },
  );
  assert.deepEqual(updated, {
    registrationMode: 'closed',
    demoEnabled: false,
    envInviteCodeConfigured: true,
    emailConfigured: false,
  });

  assert.deepEqual(await getInstanceSettings(db, { SIGNUP_INVITE_CODE: 'secret' }), updated);
});

test('invites store only a hash, enforce atomic maxUses, and revoke cleanly', async () => {
  const { db, sqlite, insertUser } = testDb();
  insertUser('admin-1', 'admin@app.test', { role: 'super_admin' });

  const created = await createInvite(db, 'admin-1', 'https://app.test', {
    label: 'Family',
    maxUses: 1,
    expiresInHours: 24,
  });
  assert.equal(created.invite.status, 'active');
  assert.equal(created.invite.label, 'Family');
  assert.equal(created.url, `https://app.test/sign-up?invite=${encodeURIComponent(created.token)}`);

  // Raw token is never persisted in SQLite.
  const stored = sqlite.prepare('SELECT token_hash FROM invite WHERE id = ?').get(created.invite.id) as {
    token_hash: string;
  };
  assert.notEqual(stored.token_hash, created.token);
  assert.match(stored.token_hash, /^[0-9a-f]{64}$/);

  const access = createDbAuthAccess(db, {});
  const foundId = await access.findValidInvite(created.token);
  assert.equal(foundId, created.invite.id);

  // Atomic consumption succeeds once and refuses the second call.
  assert.equal(await access.consumeInvite(created.invite.id), true);
  assert.equal(await access.consumeInvite(created.invite.id), false);
  assert.equal(await access.findValidInvite(created.token), null);

  const listAfterUse = await listInvites(db);
  assert.equal(listAfterUse[0]?.status, 'used_up');
  assert.equal(listAfterUse[0]?.usesCount, 1);

  const revoked = await revokeInvite(db, created.invite.id);
  assert.equal(revoked.id, created.invite.id);
  const listAfterRevoke = await listInvites(db);
  assert.equal(listAfterRevoke[0]?.status, 'revoked');
});

test('a released invite use comes back and the counter stops at zero', async () => {
  const { db, insertUser } = testDb();
  insertUser('admin-1', 'admin@app.test', { role: 'super_admin' });
  const created = await createInvite(db, 'admin-1', 'https://app.test', { maxUses: 1, expiresInHours: 24 });
  const access = createDbAuthAccess(db, {});

  assert.equal(await access.consumeInvite(created.invite.id), true);
  await access.releaseInvite(created.invite.id);
  assert.equal(await access.findValidInvite(created.token), created.invite.id);
  await access.releaseInvite(created.invite.id);
  assert.equal((await listInvites(db))[0]?.usesCount, 0);
});

test('needsSetup ignores guests, promoteIfFirstSuperAdmin is atomic, and countOtherSuperAdmins excludes banned/guests', async () => {
  const { db, insertUser } = testDb();
  const access = createDbAuthAccess(db, {});

  assert.equal(await checkNeedsSetup(db), true);
  insertUser('guest-1', 'guest@anon.test', { isAnonymous: 1 });
  assert.equal(await checkNeedsSetup(db), true);

  insertUser('u1', 'u1@app.test');
  insertUser('u2', 'u2@app.test');
  assert.equal(await checkNeedsSetup(db), false);

  assert.equal(await access.promoteIfFirstSuperAdmin('u1'), true);
  assert.equal(await access.promoteIfFirstSuperAdmin('u2'), false);
  assert.equal(await access.countOtherSuperAdmins('u1'), 0);

  insertUser('u3', 'u3@app.test', { role: 'super_admin', banned: 1 });
  assert.equal(await access.countOtherSuperAdmins('u1'), 0);

  insertUser('u4', 'u4@app.test', { role: 'super_admin', banned: 0 });
  assert.equal(await access.countOtherSuperAdmins('u1'), 1);
});

test('email invites send when sender exists, survive send failure, and enforce restrictToEmail', async () => {
  const { db, insertUser } = testDb();
  insertUser('admin-1', 'admin@app.test', { role: 'super_admin' });
  const access = createDbAuthAccess(db, {});

  const sent: Array<{ to: string; text: string }> = [];
  const okSender = {
    send: async (msg: { to: string; text: string }) => {
      sent.push({ to: msg.to, text: msg.text });
    },
  };
  const failingSender = {
    send: async () => {
      throw new Error('smtp down');
    },
  };

  // Restricted invite: forces maxUses = 1, stores normalized invitedEmail, sends email.
  const restricted = await createInvite(
    db,
    'admin-1',
    'https://app.test',
    { email: 'Alice@App.Test', restrictToEmail: true, maxUses: 5 },
    { sender: okSender, locale: 'en' },
  );
  assert.equal(restricted.emailStatus, 'sent');
  assert.equal(restricted.invite.invitedEmail, 'alice@app.test');
  assert.equal(restricted.invite.maxUses, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.to, 'alice@app.test');
  assert.ok(sent[0]?.text.includes(restricted.url));

  // Mismatched or missing email is rejected; matching email (any case) is accepted.
  assert.equal(await access.findValidInvite(restricted.token), null);
  assert.equal(await access.findValidInvite(restricted.token, 'bob@app.test'), null);
  assert.equal(await access.findValidInvite(restricted.token, 'ALICE@app.test'), restricted.invite.id);

  // Unrestricted email invite with failing sender still creates invite and reports failed.
  const unrestricted = await createInvite(
    db,
    'admin-1',
    'https://app.test',
    { email: 'bob@app.test', restrictToEmail: false, maxUses: 3 },
    { sender: failingSender, locale: 'es' },
  );
  assert.equal(unrestricted.emailStatus, 'failed');
  assert.equal(unrestricted.invite.invitedEmail, null);
  assert.equal(unrestricted.invite.maxUses, 3);
  assert.equal(await access.findValidInvite(unrestricted.token, 'anyone@app.test'), unrestricted.invite.id);
});
