import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  happyProvider,
  linkRows,
  seedProduct,
  sessionOf,
  startConnection,
  stored,
  stubProvider,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

// S4/S10: mapping a bank account of a connection to a product, or leaving it out of the sync.

test('a link maps to an owned product of its own currency, and unmaps again (S4)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  seedProduct(sqlite, userId, 'product-eur', 'EUR');
  seedProduct(sqlite, userId, 'product-cop', 'COP');
  await connectCredentials(request, cookie);
  const provider = stubProvider(
    happyProvider(() =>
      sessionOf('session-1', [{ hash: 'hash-a', uid: 'uid-a', iban: 'ES9121000418450200051332', name: 'Ana' }]),
    ),
  );
  try {
    const { state } = await startConnection(request, cookie, provider);
    await request(`/api/bank-sync/callback?code=c1&state=${state}`, { headers: { cookie } });
    const [link] = linkRows(sqlite);

    const wrongCurrency = await request(
      `/api/bank-sync/links/${link!.id}`,
      stored(cookie, { productId: 'product-cop' }, 'PATCH'),
    );
    assert.equal(wrongCurrency.status, 400);
    assert.equal(((await wrongCurrency.json()) as { code: string }).code, 'bank_product_currency_mismatch');
    assert.equal(linkRows(sqlite)[0]!.product_id, null);

    const mapped = await request(
      `/api/bank-sync/links/${link!.id}`,
      stored(cookie, { productId: 'product-eur' }, 'PATCH'),
    );
    assert.equal(mapped.status, 200);
    assert.deepEqual(await mapped.json(), { id: link!.id, productId: 'product-eur', firstSync: 'done' });
    assert.equal(linkRows(sqlite)[0]!.product_id, 'product-eur');

    const unmapped = await request(`/api/bank-sync/links/${link!.id}`, stored(cookie, { productId: null }, 'PATCH'));
    assert.equal(unmapped.status, 200);
    assert.deepEqual(await unmapped.json(), { id: link!.id, productId: null, firstSync: null });
    assert.equal(linkRows(sqlite)[0]!.product_id, null);
  } finally {
    provider.restore();
  }
});

test('a link maps only to the caller’s own products, and only its own links (S10)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const ana = await signUp('ana@example.com');
  const bob = await signUp('bob@example.com');
  seedProduct(sqlite, ana.userId, 'product-ana', 'EUR');
  seedProduct(sqlite, bob.userId, 'product-bob', 'EUR');
  await connectCredentials(request, ana.cookie);
  await connectCredentials(request, bob.cookie);
  const provider = stubProvider(
    happyProvider(() =>
      sessionOf('session-1', [{ hash: 'hash-a', uid: 'uid-a', iban: 'ES9121000418450200051332', name: 'Ana' }]),
    ),
  );
  try {
    const { state } = await startConnection(request, ana.cookie, provider);
    await request(`/api/bank-sync/callback?code=c1&state=${state}`, { headers: { cookie: ana.cookie } });
    const [link] = linkRows(sqlite);

    const foreignLink = await request(
      `/api/bank-sync/links/${link!.id}`,
      stored(bob.cookie, { productId: 'product-bob' }, 'PATCH'),
    );
    assert.equal(foreignLink.status, 404);
    assert.equal(((await foreignLink.json()) as { code: string }).code, 'bank_account_link_not_found');
    assert.equal(linkRows(sqlite)[0]!.product_id, null);

    const foreignProduct = await request(
      `/api/bank-sync/links/${link!.id}`,
      stored(ana.cookie, { productId: 'product-bob' }, 'PATCH'),
    );
    assert.equal(foreignProduct.status, 404);
    assert.equal(linkRows(sqlite)[0]!.product_id, null);
  } finally {
    provider.restore();
  }
});
