import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  json,
  linkWindows,
  movementOf,
  seedConsent,
  seedProduct,
  stored,
  stubProvider,
  syncRows,
  transactionsPage,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';

const { shiftDay } = await import('../calendar/calendar-days.ts');
const { todayIn } = await import('../../shared/dates.ts');

// S5: mapping a bank account to a product fetches its first 90 days, in that same request.

/** A user whose live consent carries one unmapped account, mapped to a EUR product on demand. */
/** A link whose user holds a sealed key, on an instance that cannot open it: no secret, or a broken one. */
async function unmappedLinkWithoutUsableSecret(secret: string | undefined) {
  const app = createTestApp(secret ? { BANK_CREDENTIALS_KEY: secret } : {});
  const { userId, cookie } = await app.signUp();
  seedProduct(app.sqlite, userId, 'product-eur', 'EUR');
  app.sqlite
    .prepare('insert into bank_credential (user_id, app_id, key_ciphertext, key_iv, created_at) values (?, ?, ?, ?, ?)')
    .run(userId, 'app-1', 'sealed', 'iv', Date.now());
  seedConsent(app.sqlite, userId, { id: 'connection-1' }, [{ hash: 'hash-a', uid: 'uid-a', productId: null }]);
  return { ...app, cookie, linkId: 'uid-a' };
}

test('an instance without the secret still maps an account, and says the sync could not run (S2, S5)', async () => {
  for (const secret of [undefined, 'c2hvcnQ=']) {
    const { request, sqlite, cookie, linkId } = await unmappedLinkWithoutUsableSecret(secret);
    const provider = stubProvider(() => json({ error: 'UNEXPECTED' }, 418));
    try {
      const res = await request(
        `/api/bank-sync/links/${linkId}`,
        stored(cookie, { productId: 'product-eur' }, 'PATCH'),
      );
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { id: linkId, productId: 'product-eur', firstSync: 'failed' });
      assert.equal(
        (sqlite.prepare('select product_id from bank_account_link where id = ?').get(linkId) as { product_id: string })
          .product_id,
        'product-eur',
      );
      assert.deepEqual(provider.calls, [], 'the bank is never called without a usable secret');
      assert.deepEqual(syncRows(sqlite), []);
    } finally {
      provider.restore();
    }
  }
});

async function unmappedLink() {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await app.signUp();
  seedProduct(app.sqlite, userId, 'product-eur', 'EUR');
  seedProduct(app.sqlite, userId, 'product-other', 'EUR');
  await connectCredentials(app.request, cookie);
  seedConsent(app.sqlite, userId, { id: 'connection-1' }, [{ hash: 'hash-a', uid: 'uid-a', productId: null }]);
  return { ...app, userId, cookie, linkId: 'uid-a' };
}

test('mapping an account fetches its first 90 days in that request and says it finished (S5)', async () => {
  const { request, sqlite, cookie, linkId } = await unmappedLink();
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? transactionsPage([movementOf()])
      : json({ error: 'UNEXPECTED' }, 418),
  );
  try {
    const res = await request(`/api/bank-sync/links/${linkId}`, stored(cookie, { productId: 'product-eur' }, 'PATCH'));
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { id: linkId, productId: 'product-eur', firstSync: 'done' });

    assert.equal(syncRows(sqlite).length, 1);
    assert.equal(syncRows(sqlite)[0]!.link_id, linkId);
    const fetch = provider.of('/accounts/uid-a/transactions');
    assert.deepEqual(
      fetch.map((call) => call.query.date_from),
      [shiftDay(todayIn('UTC'), -90)],
    );
  } finally {
    provider.restore();
  }
});

/** A Worker execution context whose `waitUntil` only records what the runtime keeps running. */
function recordingContext() {
  const tasks: Promise<unknown>[] = [];
  return {
    tasks,
    executionCtx: {
      waitUntil: (task: Promise<unknown>) => void tasks.push(task),
      passThroughOnException: () => {},
    } as ExecutionContext,
  };
}

test('the first fetch is handed to the Worker, so a reload before it ends does not lose it (S5)', async () => {
  const { request, sqlite, cookie, linkId } = await unmappedLink();
  const { tasks, executionCtx } = recordingContext();
  const atProvider = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const provider = stubProvider(async (call) => {
    if (call.path !== '/accounts/uid-a/transactions') return json({ error: 'UNEXPECTED' }, 418);
    atProvider.resolve();
    // The fetch is still in flight when the browser goes away.
    await release.promise;
    return transactionsPage([movementOf()]);
  });
  try {
    // Nobody reads this response: the browser reloaded 0.4 s into the PATCH.
    const response = request(
      `/api/bank-sync/links/${linkId}`,
      stored(cookie, { productId: 'product-eur' }, 'PATCH'),
      executionCtx,
    );
    await atProvider.promise;
    assert.equal(tasks.length, 1, 'the fetch outlives the request that started it');

    release.resolve();
    await Promise.all(tasks);
    assert.equal(syncRows(sqlite).length, 1, 'the rows land even though no client waited for them');
    assert.deepEqual(linkWindows(sqlite), { [linkId]: '2026-11-20' }, 'the window moves too');

    // A browser that does wait still gets the outcome of the fetch.
    assert.deepEqual(await (await response).json(), { id: linkId, productId: 'product-eur', firstSync: 'done' });
  } finally {
    provider.restore();
  }
});

/** The structured JSON lines a mocked console channel received, filtered to the bank sync's events. */
function bankSyncEvents(channel: { mock: { calls: { arguments: unknown[] }[] } }) {
  return channel.mock.calls.flatMap((call) => {
    const line = String(call.arguments[0]);
    if (!line.startsWith('{')) return [];
    const event = JSON.parse(line) as Record<string, unknown>;
    return typeof event.event === 'string' && event.event.startsWith('bank_sync.') ? [event] : [];
  });
}

test('a first fetch logs its start and its outcome, so a cut leaves a trace (S5)', async () => {
  const { request, cookie, linkId } = await unmappedLink();
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? transactionsPage([movementOf()])
      : json({ error: 'UNEXPECTED' }, 418),
  );
  const info = mock.method(console, 'log', () => {});
  try {
    await request(`/api/bank-sync/links/${linkId}`, stored(cookie, { productId: 'product-eur' }, 'PATCH'));
  } finally {
    provider.restore();
  }
  const records = bankSyncEvents(info);
  mock.restoreAll();

  // A runtime that kills the fetch leaves "started" alone; one that settles always closes with it.
  assert.deepEqual(
    records.map((record) => record.event),
    ['bank_sync.first_fetch_started', 'bank_sync.first_fetch_finished'],
  );
  assert.equal(records[0]!.linkId, linkId);
  assert.deepEqual(
    { outcome: records[1]!.outcome, links: records[1]!.links, movements: records[1]!.movements },
    { outcome: 'done', links: 1, movements: 1 },
  );
  assert.equal(typeof records[1]!.elapsedMs, 'number');
});

test('a first fetch that fails leaves the mapping saved and says the sync did not finish (S5)', async () => {
  const { request, sqlite, cookie, linkId } = await unmappedLink();
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? json({ error: 'INTERNAL_ERROR' }, 500)
      : json({ error: 'UNEXPECTED' }, 418),
  );
  const log = mock.method(console, 'error', () => {});
  const info = mock.method(console, 'log', () => {});
  try {
    const res = await request(`/api/bank-sync/links/${linkId}`, stored(cookie, { productId: 'product-eur' }, 'PATCH'));
    const events = log.mock.calls.map((call) => JSON.parse(String(call.arguments[0])) as Record<string, unknown>);
    const records = bankSyncEvents(info);
    mock.restoreAll();

    assert.equal(res.status, 200, 'the mapping is saved even when the bank does not answer');
    assert.deepEqual(await res.json(), { id: linkId, productId: 'product-eur', firstSync: 'failed' });
    assert.equal(
      (sqlite.prepare('select product_id from bank_account_link where id = ?').get(linkId) as { product_id: string })
        .product_id,
      'product-eur',
    );
    assert.deepEqual(syncRows(sqlite), []);
    assert.ok(
      events.some((event) => event.event === 'bank_sync.link_failed'),
      'the failure is logged',
    );
    const finished = records.find((record) => record.event === 'bank_sync.first_fetch_finished');
    assert.equal(finished?.outcome, 'failed', 'a first fetch that brought nothing says so');
    assert.equal(finished?.links, 0);
  } finally {
    provider.restore();
  }
});

test('unmapping an account, or remapping a mapped one, fetches nothing (S4)', async () => {
  const { request, sqlite, cookie, linkId } = await unmappedLink();
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? transactionsPage([movementOf()])
      : json({ error: 'UNEXPECTED' }, 418),
  );
  try {
    await request(`/api/bank-sync/links/${linkId}`, stored(cookie, { productId: 'product-eur' }, 'PATCH'));
    const remapped = await request(
      `/api/bank-sync/links/${linkId}`,
      stored(cookie, { productId: 'product-other' }, 'PATCH'),
    );
    assert.deepEqual(await remapped.json(), { id: linkId, productId: 'product-other', firstSync: null });

    const unmapped = await request(`/api/bank-sync/links/${linkId}`, stored(cookie, { productId: null }, 'PATCH'));
    assert.deepEqual(await unmapped.json(), { id: linkId, productId: null, firstSync: null });

    assert.equal(provider.of('/accounts/uid-a/transactions').length, 1, 'only the first mapping fetches');
    assert.equal(syncRows(sqlite).length, 1);
  } finally {
    provider.restore();
  }
});

test('an account whose consent ran out still maps, and says the first sync could not run (S9)', async () => {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await app.signUp();
  seedProduct(app.sqlite, userId, 'product-eur', 'EUR');
  await connectCredentials(app.request, cookie);
  seedConsent(app.sqlite, userId, { id: 'connection-1', validUntil: Date.parse('2026-11-01T00:00:00Z') }, [
    { hash: 'hash-a', uid: 'uid-a', productId: null },
  ]);
  const provider = stubProvider(() => json({ error: 'UNEXPECTED' }, 418));
  const info = mock.method(console, 'log', () => {});
  try {
    const res = await app.request('/api/bank-sync/links/uid-a', stored(cookie, { productId: 'product-eur' }, 'PATCH'));
    const records = bankSyncEvents(info);
    mock.restoreAll();

    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { id: 'uid-a', productId: 'product-eur', firstSync: 'failed' });
    // The attended fetch is the one that spends quota, so that is the call that must not happen: the
    // bank list the PSU check reads is metadata, and it runs before the fetch is known to be pointless.
    assert.deepEqual(provider.of('/accounts/uid-a/transactions'), [], 'a consent past its validity is never fetched');
    // No target is a failed first fetch too, and it is the one that used to leave no trace at all.
    const finished = records.find((record) => record.event === 'bank_sync.first_fetch_finished');
    assert.equal(finished?.outcome, 'failed');
  } finally {
    provider.restore();
  }
});
