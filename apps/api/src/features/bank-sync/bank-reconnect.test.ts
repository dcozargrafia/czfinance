import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  connectionRows,
  happyProvider,
  stored,
  json,
  linkRows,
  redirectPath,
  seedProduct,
  sessionOf,
  startConnection,
  stubProvider,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

// S3/S4: reconnecting a bank, and what a failure partway through a callback leaves behind.

test('a failed revoke of the replaced session still leaves the new consent active and connected (D9)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  let sessionId = 'session-1';
  let uid = 'uid-first';
  const provider = stubProvider((call) =>
    call.method === 'DELETE'
      ? json({ error: 'INTERNAL_ERROR', message: 'session store unavailable' }, 500)
      : happyProvider(() =>
          sessionOf(sessionId, [{ hash: 'hash-a', uid, iban: 'ES9121000418450200051332', name: 'Ana' }]),
        )(call),
  );
  try {
    const first = await startConnection(request, cookie, provider);
    const connected = await request(`/api/bank-sync/callback?code=c1&state=${first.state}`, { headers: { cookie } });
    assert.equal(redirectPath(connected), 'https://app.test/accounts?bankSync=connected');

    sessionId = 'session-2';
    uid = 'uid-second';
    const second = await startConnection(request, cookie, provider);
    const res = await request(`/api/bank-sync/callback?code=c2&state=${second.state}`, { headers: { cookie } });
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=connected');

    const connections = connectionRows(sqlite);
    assert.deepEqual(
      connections.filter((row) => row.status === 'active').map((row) => row.session_id),
      ['session-2'],
    );
    assert.equal(connections.find((row) => row.status === 'expired')!.session_id, 'session-1');
    assert.deepEqual(
      provider.of('/sessions/session-1').map((call) => call.method),
      ['DELETE'],
    );
    assert.deepEqual(
      linkRows(sqlite).map((link) => link.eb_account_uid),
      ['uid-second'],
    );
  } finally {
    provider.restore();
  }
});

test('a failure retiring the replaced consent never undoes the new one (S3)', async (t) => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  let sessionId = 'session-1';
  const provider = stubProvider(
    happyProvider(() =>
      sessionOf(sessionId, [{ hash: 'hash-a', uid: sessionId, iban: 'ES9121000418450200051332', name: 'Ana' }]),
    ),
  );
  try {
    const first = await startConnection(request, cookie, provider);
    await request(`/api/bank-sync/callback?code=c1&state=${first.state}`, { headers: { cookie } });

    sessionId = 'session-2';
    const second = await startConnection(request, cookie, provider);
    // The old session is revoked at the bank, then marking its row expired fails.
    const prepare = sqlite.prepare.bind(sqlite);
    t.mock.method(sqlite, 'prepare', (sql: string) => {
      if (sql.startsWith('update "bank_connection" set "status" = ?')) throw new Error('disk full');
      return prepare(sql);
    });

    const res = await request(`/api/bank-sync/callback?code=c2&state=${second.state}`, { headers: { cookie } });
    t.mock.restoreAll();
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=connected');
    assert.deepEqual(provider.of('/sessions/session-2'), [], 'the new consent is never revoked');
    assert.equal(connectionRows(sqlite).find((row) => row.session_id === 'session-2')!.status, 'active');
  } finally {
    provider.restore();
  }
});

test('a link write that fails revokes the new session and keeps the old consent (R3, R4)', async (t) => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  seedProduct(sqlite, userId, 'product-1');
  await connectCredentials(request, cookie);
  let sessionId = 'session-1';
  let uid = 'uid-first';
  const provider = stubProvider(
    happyProvider(() =>
      sessionOf(sessionId, [
        { hash: 'hash-a', uid, iban: 'ES9121000418450200051332', name: 'Ana' },
        { hash: 'hash-b', uid: 'uid-b', iban: 'ES7620770024003102575766', name: 'Hucha' },
      ]),
    ),
  );
  try {
    const first = await startConnection(request, cookie, provider);
    await request(`/api/bank-sync/callback?code=c1&state=${first.state}`, { headers: { cookie } });
    const old = connectionRows(sqlite)[0]!;
    const mapped = await request(
      `/api/bank-sync/links/${linkRows(sqlite)[0]!.id}`,
      stored(cookie, { productId: 'product-1' }, 'PATCH'),
    );
    assert.equal(mapped.status, 200);

    sessionId = 'session-2';
    uid = 'uid-second';
    const second = await startConnection(request, cookie, provider);
    // The second account's link cannot be written. The accounts land with the connection in one
    // transaction, so neither the links nor the new consent survive the failure.
    const prepare = sqlite.prepare.bind(sqlite);
    let linkWrites = 0;
    t.mock.method(sqlite, 'prepare', (sql: string) => {
      if (sql.includes('insert into "bank_account_link"') && (linkWrites += 1) === 2) throw new Error('disk full');
      return prepare(sql);
    });

    const res = await request(`/api/bank-sync/callback?code=c2&state=${second.state}`, { headers: { cookie } });
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=error');
    assert.deepEqual(provider.of('/sessions/session-1'), [], 'the consent the user had is left alone');
    assert.deepEqual(
      provider.of('/sessions/session-2').map((call) => call.method),
      ['DELETE'],
    );

    const connections = connectionRows(sqlite);
    const previous = connections.find((row) => row.id === old.id)!;
    assert.equal(previous.status, 'active');
    assert.equal(previous.session_id, 'session-1');
    const fresh = connections.find((row) => row.id !== previous.id)!;
    assert.equal(fresh.status, 'failed');
    assert.equal(fresh.session_id, null);
    assert.deepEqual(
      linkRows(sqlite).map((link) => [link.identification_hash, link.connection_id, link.product_id]),
      [
        ['hash-a', old.id, 'product-1'],
        ['hash-b', old.id, null],
      ],
    );
  } finally {
    provider.restore();
  }
});

test('a revoke that fails keeps the new session on the failed row for a later delete (R1-001)', async (t) => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  // The bank did create a session, the link write fails, and the revoke of that session fails too.
  const provider = stubProvider((call) =>
    call.method === 'DELETE'
      ? json({ error: 'INTERNAL_ERROR', message: 'session store unavailable' }, 500)
      : happyProvider(() =>
          sessionOf('session-1', [
            { hash: 'hash-a', uid: 'uid-a', iban: 'ES9121000418450200051332', name: 'Ana' },
            { hash: 'hash-b', uid: 'uid-b', iban: 'ES7620770024003102575766', name: 'Hucha' },
          ]),
        )(call),
  );
  const log = t.mock.method(console, 'error', () => {});
  try {
    const { state } = await startConnection(request, cookie, provider);
    const prepare = sqlite.prepare.bind(sqlite);
    let linkWrites = 0;
    t.mock.method(sqlite, 'prepare', (sql: string) => {
      if (sql.includes('insert into "bank_account_link"') && (linkWrites += 1) === 2) throw new Error('disk full');
      return prepare(sql);
    });

    const res = await request(`/api/bank-sync/callback?code=c1&state=${state}`, { headers: { cookie } });
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=error');
    assert.deepEqual(
      provider.of('/sessions/session-1').map((call) => call.method),
      ['DELETE'],
    );
    const events = log.mock.calls.map((call) => String(call.arguments[0]));
    t.mock.restoreAll();

    const [row] = connectionRows(sqlite);
    assert.equal(row!.status, 'failed');
    assert.equal(row!.session_id, 'session-1', 'a consent the bank still holds is not forgotten');
    assert.deepEqual(linkRows(sqlite), [], 'the accounts of a connection that failed are not linked');
    assert.ok(events.some((line) => line.includes('bank_sync.callback_session_not_revoked')));
    assert.ok(!events.some((line) => line.includes('session-1')), 'the session id never reaches a log');
  } finally {
    provider.restore();
  }
});

test('a status write that fails still ends in the error redirect, never a 500 (R3)', async (t) => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  const provider = stubProvider((call) =>
    call.path === '/sessions' && call.method === 'POST'
      ? json({ error: 'SESSION_NOT_CREATED', message: 'code expired' }, 400)
      : happyProvider(() => sessionOf('s', []))(call),
  );
  // The row cannot be marked failed: the browser still has to learn that the flow ended.
  const prepare = sqlite.prepare.bind(sqlite);
  t.mock.method(sqlite, 'prepare', (sql: string) => {
    if (sql.startsWith('update "bank_connection" set "status"')) throw new Error('database is down');
    return prepare(sql);
  });
  const log = t.mock.method(console, 'error', () => {});
  try {
    const { state } = await startConnection(request, cookie, provider);
    const res = await request(`/api/bank-sync/callback?code=code-1&state=${state}`, { headers: { cookie } });
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=error');
    assert.equal(connectionRows(sqlite)[0]!.status, 'pending', 'the row keeps the status it had');
    assert.ok(
      log.mock.calls.some(
        (call) =>
          (JSON.parse(String(call.arguments[0])) as { event: string }).event === 'bank_sync.callback_status_failed',
      ),
    );
  } finally {
    provider.restore();
  }
});

test('reconnecting keeps the product mapping, by identification hash (S4)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  seedProduct(sqlite, userId, 'product-1');
  await connectCredentials(request, cookie);
  let uid = 'uid-first';
  let sessionId = 'session-1';
  const provider = stubProvider(
    happyProvider(() => sessionOf(sessionId, [{ hash: 'hash-a', uid, iban: 'ES9121000418450200051332', name: 'Ana' }])),
  );
  try {
    const first = await startConnection(request, cookie, provider);
    await request(`/api/bank-sync/callback?code=c1&state=${first.state}`, { headers: { cookie } });
    const [link] = linkRows(sqlite);
    const mapped = await request(
      `/api/bank-sync/links/${link!.id}`,
      stored(cookie, { productId: 'product-1' }, 'PATCH'),
    );
    assert.equal(mapped.status, 200);

    uid = 'uid-second';
    sessionId = 'session-2';
    const second = await startConnection(request, cookie, provider);
    const res = await request(`/api/bank-sync/callback?code=c2&state=${second.state}`, { headers: { cookie } });
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=connected');

    const links = linkRows(sqlite);
    assert.equal(links.length, 1, 'the same account is one link, not a second one');
    assert.equal(links[0]!.product_id, 'product-1');
    assert.equal(links[0]!.eb_account_uid, 'uid-second');

    const connections = connectionRows(sqlite);
    assert.equal(connections.length, 2);
    const active = connections.filter((row) => row.status === 'active');
    assert.deepEqual(
      active.map((row) => row.session_id),
      ['session-2'],
    );
    assert.equal(connections.find((row) => row.status === 'expired')!.session_id, 'session-1');
    assert.deepEqual(
      provider.of('/sessions/session-1').map((call) => call.method),
      ['DELETE'],
    );
  } finally {
    provider.restore();
  }
});
