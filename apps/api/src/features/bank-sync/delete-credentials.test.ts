import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  connectionRows,
  happyProvider,
  json,
  linkRows,
  seedMovement,
  seedProduct,
  seedConsent,
  seedSyncRow,
  sessionOf,
  stubProvider,
  syncRows,
  transactionRows,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

/**
 * Removing the credentials (S2, design "Security" delete): the connections, their links and the
 * staged movements go, every stored consent is revoked at the bank best effort, and booked
 * movements stay because they are the user's ledger.
 */

type Deleted = {
  enabled: boolean;
  configured: boolean;
  appId: string | null;
  revoked: boolean;
  validUntil: string | null;
};

const remove = async (request: ReturnType<typeof createTestApp>['request'], cookie: string) => {
  const res = await request('/api/bank-sync/credentials', { method: 'DELETE', headers: { cookie } });
  assert.equal(res.status, 200);
  return (await res.json()) as Deleted;
};

test('removing the credentials deletes the connections, their links and the staged rows, and revokes every session (S2)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  seedProduct(sqlite, userId, 'product-eur');
  await connectCredentials(request, cookie);
  seedConsent(sqlite, userId, { id: 'connection-1', sessionId: 'session-1' }, [
    { hash: 'hash-a', uid: 'uid-a', productId: null },
  ]);
  seedConsent(sqlite, userId, { id: 'connection-2', sessionId: 'session-2' }, [
    { hash: 'hash-b', uid: 'uid-b', productId: null },
  ]);
  seedSyncRow(sqlite, userId, { linkId: 'uid-a', externalId: 'pending-1' });
  // The row of a movement the user already booked, and the movement itself.
  seedMovement(sqlite, userId, { id: 'movement-1', productId: 'product-eur' });
  seedSyncRow(sqlite, userId, {
    linkId: 'uid-a',
    externalId: 'booked-1',
    status: 'accepted',
    transactionId: 'movement-1',
  });
  seedSyncRow(sqlite, userId, { linkId: 'uid-b', externalId: 'dismissed-1', status: 'dismissed' });
  const provider = stubProvider(happyProvider(() => sessionOf('session-1', [])));
  try {
    const deleted = await remove(request, cookie);

    // Every consent is revoked, so there is no expiry left to announce.
    assert.deepEqual(deleted, { enabled: true, configured: false, appId: null, revoked: true, validUntil: null });
    assert.deepEqual(connectionRows(sqlite), []);
    assert.deepEqual(linkRows(sqlite), []);
    assert.deepEqual(syncRows(sqlite), [], 'the staged rows of those connections go with them');
    assert.deepEqual(
      transactionRows(sqlite).map((row) => row.id),
      ['movement-1'],
      'a booked movement is the user’s ledger and stays',
    );
    assert.deepEqual(
      provider.of('/sessions/session-1').map((call) => call.method),
      ['DELETE'],
    );
    assert.deepEqual(
      provider.of('/sessions/session-2').map((call) => call.method),
      ['DELETE'],
    );
    assert.equal((sqlite.prepare('SELECT count(*) AS n FROM bank_credential').get() as { n: number }).n, 0);
  } finally {
    provider.restore();
  }
});

test('a revoke that fails still deletes everything here, and the answer says the consent stayed (S2)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  await connectCredentials(request, cookie);
  const validUntil = 1_700_000_000_000;
  seedConsent(sqlite, userId, { id: 'connection-1', sessionId: 'session-1', validUntil }, [
    { hash: 'hash-a', uid: 'uid-a', productId: null },
  ]);
  seedSyncRow(sqlite, userId, { linkId: 'uid-a', externalId: 'pending-1' });
  const provider = stubProvider((call) =>
    call.method === 'DELETE'
      ? json({ error: 'INTERNAL_ERROR' }, 500)
      : happyProvider(() => sessionOf('session-1', []))(call),
  );
  try {
    const deleted = await remove(request, cookie);

    assert.equal(deleted.revoked, false, 'the consent is still live at the bank');
    assert.equal(deleted.validUntil, new Date(validUntil).toISOString(), 'so the user is told until when');
    assert.deepEqual(connectionRows(sqlite), []);
    assert.deepEqual(linkRows(sqlite), []);
    assert.deepEqual(syncRows(sqlite), []);
  } finally {
    provider.restore();
  }
});

test('a key that can no longer be opened deletes the rows and reports the consent as still live (R4)', async (t) => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  await connectCredentials(request, cookie);
  seedConsent(sqlite, userId, { id: 'connection-1', sessionId: 'session-1' }, [
    { hash: 'hash-a', uid: 'uid-a', productId: null },
  ]);
  // Sealed with another key: nothing can revoke the session any more.
  sqlite.prepare("UPDATE bank_credential SET key_ciphertext = 'not-a-ciphertext'").run();
  const provider = stubProvider(happyProvider(() => sessionOf('session-1', [])));
  const log = t.mock.method(console, 'error', () => {});
  try {
    const deleted = await remove(request, cookie);

    assert.equal(deleted.revoked, false);
    assert.deepEqual(connectionRows(sqlite), []);
    assert.deepEqual(provider.calls, [], 'nothing is sent with a key that cannot be opened');
    assert.ok(
      log.mock.calls.some(
        (call) =>
          (JSON.parse(String(call.arguments[0])) as { event: string }).event === 'bank_sync.session_revoke_failed',
      ),
    );
    assert.ok(!JSON.stringify(log.mock.calls).includes('session-1'), 'no session id reaches a log');
  } finally {
    provider.restore();
  }
});

test('removing credentials that were never stored is not an error, and claims nothing (S1)', async () => {
  const { request, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();

  assert.deepEqual(await remove(request, cookie), {
    enabled: true,
    configured: false,
    appId: null,
    revoked: true,
    validUntil: null,
  });
});

test('one user’s delete leaves another user’s connections and consent alone (S10)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const ana = await signUp('ana@example.com');
  const bob = await signUp('bob@example.com');
  await connectCredentials(request, ana.cookie);
  await connectCredentials(request, bob.cookie);
  seedConsent(sqlite, ana.userId, { id: 'connection-ana', sessionId: 'session-ana' }, [
    { hash: 'hash-a', uid: 'uid-a', productId: null },
  ]);
  const provider = stubProvider(happyProvider(() => sessionOf('session-1', [])));
  try {
    assert.equal((await remove(request, bob.cookie)).revoked, true);
    assert.deepEqual(
      connectionRows(sqlite).map((row) => row.id),
      ['connection-ana'],
    );
    assert.deepEqual(provider.calls, [], 'another user’s session is never revoked');
  } finally {
    provider.restore();
  }
});
