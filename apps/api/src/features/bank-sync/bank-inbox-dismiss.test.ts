import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  json,
  movementOf,
  seedConsent,
  seedProduct,
  seedSettings,
  seedSyncRow,
  stubProvider,
  syncRows,
  transactionsPage,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

const { syncBankAccounts } = await import('./sync-bank-accounts.ts');

// S5: dismissing is the user saying "not this one". It never comes back, not even from the next
// fetch, which is exactly what a re-read of the same movement would otherwise offer again.

const NOW = new Date('2026-11-30T13:17:00Z');

type DismissResult = { dismissed: number };

/** Ana with a credential, one live consent and its account mapped to a product. */
async function mappedUser() {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur', 'EUR');
  await connectCredentials(app.request, ana.cookie);
  seedConsent(app.sqlite, ana.userId, { id: 'connection-1' }, [
    { hash: 'hash-a', uid: 'uid-a', productId: 'product-eur' },
  ]);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

const dismiss = async (request: ReturnType<typeof createTestApp>['request'], cookie: string, rowIds: string[]) => {
  const res = await request('/api/bank-sync/inbox/dismiss', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ rowIds }),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as DismissResult;
};

const pending = async (request: ReturnType<typeof createTestApp>['request'], cookie: string) => {
  const res = await request('/api/bank-sync/inbox', { headers: { cookie } });
  return ((await res.json()) as { pending: number }).pending;
};

test('a dismissed row leaves the inbox and a later fetch never brings it back (S5)', async () => {
  const { db, cookie, request, sqlite, userId } = await mappedUser();
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? transactionsPage([movementOf()])
      : json({ error: 'UNEXPECTED' }, 418),
  );
  try {
    await syncBankAccounts(db, userId, BANK_KEY, NOW);
    const row = syncRows(sqlite)[0]!;
    assert.equal(await pending(request, cookie), 1);

    assert.deepEqual(await dismiss(request, cookie, [row.id]), { dismissed: 1 });
    assert.equal(await pending(request, cookie), 0);

    await syncBankAccounts(db, userId, BANK_KEY, NOW);
    assert.equal(await pending(request, cookie), 0);
    assert.deepEqual(
      syncRows(sqlite).map((stored) => [stored.external_id, stored.status]),
      [['ref-1', 'dismissed']],
    );
  } finally {
    provider.restore();
  }
});

test('dismissing twice counts only the rows that were still pending (S5)', async () => {
  const { cookie, request, sqlite, userId } = await mappedUser();
  const row = seedSyncRow(sqlite, userId, { linkId: 'uid-a', externalId: 'ref-1' });

  assert.deepEqual(await dismiss(request, cookie, [row]), { dismissed: 1 });
  assert.deepEqual(await dismiss(request, cookie, [row]), { dismissed: 0 });
  assert.equal(syncRows(sqlite)[0]!.status, 'dismissed');
});

test('a row of another user is never dismissed by the caller (S10)', async () => {
  const { cookie, request, sqlite, userId, signUp } = await mappedUser();
  const bob = await signUp('bob@example.com');
  seedSettings(sqlite, bob.userId);
  const hers = seedSyncRow(sqlite, userId, { linkId: 'uid-a', externalId: 'ref-1' });

  assert.deepEqual(await dismiss(request, bob.cookie, [hers]), { dismissed: 0 });
  assert.equal(syncRows(sqlite)[0]!.status, 'pending');
  assert.equal(await pending(request, cookie), 1);
});

test('a whole inbox can be dismissed at once, past D1’s 100 bound parameters (S5)', async () => {
  const { request, sqlite, cookie, userId } = await mappedUser();
  const rowIds = Array.from({ length: 120 }, (_, index) =>
    seedSyncRow(sqlite, userId, { linkId: 'uid-a', externalId: `ref-${index}`, title: `Movimiento ${index}` }),
  );

  assert.deepEqual(await dismiss(request, cookie, rowIds), { dismissed: 120 });
});
