import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  json,
  linkWindows,
  movementOf,
  SAN_A,
  seedConsent,
  seedProduct,
  stubProvider,
  syncRows,
  transactionsPage,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';

const { syncBankAccounts } = await import('./sync-bank-accounts.ts');

// S1/S2/S3/S4: syncing one linked account on demand, with the user present.

const NOW = new Date('2026-11-30T13:17:00Z');

/** What a browser sends on the request that asks for a sync. */
const BROWSER = {
  'cf-connecting-ip': '203.0.113.7',
  'user-agent': 'Mozilla/5.0 (Macintosh)',
  referer: 'https://app.test/accounts',
  accept: 'application/json',
  'accept-charset': 'utf-8',
  'accept-encoding': 'gzip',
  'accept-language': 'es-ES,es;q=0.9',
};

/** The PSU headers those request headers have to become, named the way the provider receives them. */
const PSU_OF_BROWSER = {
  'psu-ip-address': '203.0.113.7',
  'psu-user-agent': 'Mozilla/5.0 (Macintosh)',
  'psu-referer': 'https://app.test/accounts',
  'psu-accept': 'application/json',
  'psu-accept-charset': 'utf-8',
  'psu-accept-encoding': 'gzip',
  'psu-accept-language': 'es-ES,es;q=0.9',
};

/** A user whose live consent carries one mapped account, with a usable key. */
async function mappedUser(
  links: Parameters<typeof seedConsent>[3] = [{ hash: 'hash-a', uid: 'uid-a', productId: 'product-eur' }],
) {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await app.signUp();
  seedProduct(app.sqlite, userId, 'product-eur', 'EUR');
  seedProduct(app.sqlite, userId, 'product-b', 'EUR');
  await connectCredentials(app.request, cookie);
  seedConsent(app.sqlite, userId, { id: 'connection-1' }, links);
  return { ...app, userId, cookie };
}

/** The bank the user can reach, and what its answer to a movement fetch is. */
const providerOf = (aspsp: unknown, answer: () => Response) =>
  stubProvider((call) => {
    if (call.path === '/aspsps') return json({ aspsps: [aspsp] });
    if (call.path.endsWith('/transactions')) return answer();
    return json({ error: 'UNEXPECTED' }, 418);
  });

const asked = (cookie: string) => ({ method: 'POST', headers: { cookie, ...BROWSER } });

test('a sync the user asks for sends every PSU header the browser carries (S2)', async () => {
  const { request, cookie } = await mappedUser();
  const provider = providerOf(SAN_A, () => transactionsPage([movementOf()]));
  try {
    const res = await request('/api/bank-sync/links/uid-a/sync', asked(cookie));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { id: 'uid-a', firstSync: 'done', movements: 1, unconfirmed: 0 });

    const [fetch] = provider.of('/accounts/uid-a/transactions');
    assert.ok(fetch, 'the account is fetched');
    for (const [name, value] of Object.entries(PSU_OF_BROWSER)) assert.equal(fetch.headers[name], value, name);
  } finally {
    provider.restore();
  }
});

test('the first fetch of a mapping sends them too, so it spends the attended quota (S2)', async () => {
  const { request, cookie } = await mappedUser([{ hash: 'hash-a', uid: 'uid-a', productId: null }]);
  const provider = providerOf(SAN_A, () => transactionsPage([movementOf()]));
  try {
    const res = await request('/api/bank-sync/links/uid-a', {
      method: 'PATCH',
      headers: { cookie, 'content-type': 'application/json', ...BROWSER },
      body: JSON.stringify({ productId: 'product-eur' }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { id: 'uid-a', productId: 'product-eur', firstSync: 'done' });

    const [fetch] = provider.of('/accounts/uid-a/transactions');
    assert.ok(fetch, 'the account is fetched');
    for (const [name, value] of Object.entries(PSU_OF_BROWSER)) assert.equal(fetch.headers[name], value, name);
  } finally {
    provider.restore();
  }
});

test('the daily sync sends no PSU header: nobody is in front of the app (S2)', async () => {
  const { db, userId } = await mappedUser();
  const provider = providerOf(SAN_A, () => transactionsPage([movementOf()]));
  try {
    const result = await syncBankAccounts(db, userId, BANK_KEY, NOW);
    assert.equal(result.movements, 1);
    assert.ok(provider.calls.length > 0);
    for (const call of provider.calls) {
      assert.deepEqual(
        Object.keys(call.headers).filter((name) => name.startsWith('psu-')),
        [],
        `${call.method} ${call.path}`,
      );
    }
  } finally {
    provider.restore();
  }
});

test('a bank that demands PSU headers we cannot build fails before spending the quota (S2, S3)', async () => {
  const { request, cookie } = await mappedUser();
  // `Psu-Geo-Location` is not something a request headers can describe, so the set never covers it.
  const provider = providerOf({ ...SAN_A, required_psu_headers: ['Psu-Ip-Address', 'Psu-Geo-Location'] }, () =>
    transactionsPage([movementOf()]),
  );
  try {
    const res = await request('/api/bank-sync/links/uid-a/sync', asked(cookie));
    const body = (await res.json()) as { code: string; message: string };

    assert.equal(res.status, 422);
    assert.equal(body.code, 'bank_psu_headers_required');
    assert.deepEqual(
      provider.of('/accounts/uid-a/transactions'),
      [],
      'the quota is not spent on a call the bank refuses',
    );
  } finally {
    provider.restore();
  }
});

test('a bank that answers 422 PSU_HEADER_NOT_PROVIDED becomes our own translated error (S3)', async () => {
  const { request, cookie } = await mappedUser();
  const provider = providerOf(SAN_A, () => json({ error: 'PSU_HEADER_NOT_PROVIDED' }, 422));
  try {
    const res = await request('/api/bank-sync/links/uid-a/sync', asked(cookie));
    const body = (await res.json()) as { code: string; message: string };

    assert.equal(res.status, 422);
    assert.equal(body.code, 'bank_psu_headers_required');
    assert.ok(body.message.length > 0);
    assert.ok(!body.message.includes('PSU_HEADER_NOT_PROVIDED'), 'the provider name never reaches the user');
  } finally {
    provider.restore();
  }
});

test('a bank that answers 429 becomes an error that tells the user to wait hours, not to retry (S3, S8)', async () => {
  const { request, cookie } = await mappedUser();
  const provider = providerOf(SAN_A, () => json({ error: 'ASPSP_RATE_LIMIT_EXCEEDED' }, 429));
  // One message per language, so the catalog is what answers, not a string in the code.
  const wait: [locale: string, word: RegExp][] = [
    ['en', /hours/],
    ['es', /horas/],
  ];
  try {
    for (const [locale, word] of wait) {
      const res = await request('/api/bank-sync/links/uid-a/sync', {
        method: 'POST',
        headers: { cookie, ...BROWSER, 'accept-language': locale },
      });
      const body = (await res.json()) as { code: string; message: string };

      assert.equal(res.status, 429);
      assert.equal(body.code, 'bank_rate_limited');
      assert.match(body.message, word);
      assert.ok(!body.message.includes('ASPSP'), 'nothing the bank said reaches the user');
    }
  } finally {
    provider.restore();
  }
});

test('another user’s link is not found, and the bank is never called (S4)', async () => {
  const { request, sqlite, signUp } = await mappedUser();
  const bob = await signUp('bob@example.com');
  const provider = providerOf(SAN_A, () => transactionsPage([movementOf()]));
  try {
    const res = await request('/api/bank-sync/links/uid-a/sync', asked(bob.cookie));
    assert.equal(res.status, 404);
    assert.equal(((await res.json()) as { code: string }).code, 'bank_account_link_not_found');
    assert.deepEqual(provider.calls, [], 'the bank is not touched for a link that is not the caller’s');
    assert.deepEqual(syncRows(sqlite), []);
  } finally {
    provider.restore();
  }
});

test('a sync stores the movements of its own account only (S1)', async () => {
  const { request, sqlite, cookie } = await mappedUser([
    { hash: 'hash-a', uid: 'uid-a', productId: 'product-eur' },
    { hash: 'hash-b', uid: 'uid-b', productId: 'product-b' },
  ]);
  const provider = stubProvider((call) => {
    if (call.path === '/aspsps') return json({ aspsps: [SAN_A] });
    if (call.path === '/accounts/uid-a/transactions') return transactionsPage([movementOf()]);
    return json({ error: 'UNEXPECTED' }, 418);
  });
  try {
    const res = await request('/api/bank-sync/links/uid-a/sync', asked(cookie));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { id: 'uid-a', firstSync: 'done', movements: 1, unconfirmed: 0 });

    assert.deepEqual(
      syncRows(sqlite).map((row) => [row.link_id, row.external_id]),
      [['uid-a', 'ref-1']],
    );
    assert.deepEqual(linkWindows(sqlite), { 'uid-a': '2026-11-20', 'uid-b': null });
    assert.deepEqual(provider.of('/accounts/uid-b/transactions'), []);
  } finally {
    provider.restore();
  }
});

test('a sync the user asks for logs its start and its outcome with its trigger (S1)', async () => {
  const { request, cookie } = await mappedUser();
  const provider = providerOf(SAN_A, () => transactionsPage([movementOf()]));
  const info = mock.method(console, 'log', () => {});
  try {
    await request('/api/bank-sync/links/uid-a/sync', asked(cookie));
  } finally {
    provider.restore();
  }
  const records = info.mock.calls.flatMap((call) => {
    const line = String(call.arguments[0]);
    return line.startsWith('{') ? [JSON.parse(line) as Record<string, unknown>] : [];
  });
  mock.restoreAll();

  const events = records.filter((record) => String(record.event).startsWith('bank_sync.first_fetch_'));
  assert.deepEqual(
    events.map((record) => [record.event, record.trigger]),
    [
      ['bank_sync.first_fetch_started', 'manual'],
      ['bank_sync.first_fetch_finished', 'manual'],
    ],
  );
});

test('a sync counts as new only what it stored, not what the bank sent again (#113)', async () => {
  const { request, cookie } = await mappedUser();
  const provider = providerOf(SAN_A, () => transactionsPage([movementOf()]));
  try {
    await request('/api/bank-sync/links/uid-a/sync', asked(cookie));
    const res = await request('/api/bank-sync/links/uid-a/sync', asked(cookie));

    assert.deepEqual(await res.json(), { id: 'uid-a', firstSync: 'done', movements: 0, unconfirmed: 0 });
  } finally {
    provider.restore();
  }
});

test('a sync says how many booked movements the bank sent without an id yet (#113)', async () => {
  const { request, sqlite, cookie } = await mappedUser();
  // Santander books today's movement before it gives it an id: the next sync brings it.
  const provider = providerOf(SAN_A, () =>
    transactionsPage([movementOf(), movementOf({ entry_reference: null, transaction_id: null })]),
  );
  try {
    const res = await request('/api/bank-sync/links/uid-a/sync', asked(cookie));

    assert.deepEqual(await res.json(), { id: 'uid-a', firstSync: 'done', movements: 1, unconfirmed: 1 });
    assert.equal(syncRows(sqlite).length, 1, 'the movement without an id is still not stored');
  } finally {
    provider.restore();
  }
});
