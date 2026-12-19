import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DatabaseSync } from 'node:sqlite';
import { createTestApp } from '../../test/app.ts';

const { aesKeyFrom, decrypt } = await import('../../shared/aes-gcm.ts');
const { MAX_PRIVATE_KEY_CHARS } = await import('./private-key.ts');

/** A 32-byte instance secret in the base64 the Worker secret holds. */
const BANK_KEY = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

/** The PEM body a `.pem` file has: 64-column base64 between the headers. */
const pemOf = (der: ArrayBuffer) => {
  const body = btoa(String.fromCharCode(...new Uint8Array(der)));
  const wrapped = body.match(/.{1,64}/g)!.join('\n');
  return `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----\n`;
};

/** A generated key pair: `generateKey` types the asymmetric answer as either key or pair. */
const keyPairOf = (generated: CryptoKey | CryptoKeyPair): CryptoKeyPair => {
  if (!('privateKey' in generated)) throw new Error('expected a key pair');
  return generated;
};

/** The PKCS#8 bytes of a private key: `exportKey` types its answer as bytes or a JWK. */
const pkcs8Of = async (key: CryptoKey): Promise<ArrayBuffer> => {
  const der = await crypto.subtle.exportKey('pkcs8', key);
  if (!(der instanceof ArrayBuffer)) throw new Error('expected PKCS#8 bytes');
  return der;
};

/** One RSA key for the whole file: generating one is the slowest thing here. */
let rsaPemPromise: Promise<string> | null = null;
const rsaPem = () => {
  rsaPemPromise ??= (async () =>
    pemOf(
      await pkcs8Of(
        keyPairOf(
          await crypto.subtle.generateKey(
            {
              name: 'RSASSA-PKCS1-v1_5',
              modulusLength: 2048,
              publicExponent: new Uint8Array([1, 0, 1]),
              hash: 'SHA-256',
            },
            true,
            ['sign', 'verify'],
          ),
        ).privateKey,
      ),
    ))();
  return rsaPemPromise;
};

/** A key of the right shape that cannot sign RS256. */
async function ecPem() {
  const generated = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return pemOf(await pkcs8Of(keyPairOf(generated).privateKey));
}

type CredentialRow = { app_id: string; key_ciphertext: string; key_iv: string };

const credentialRow = (sqlite: DatabaseSync, userId: string) =>
  sqlite.prepare('select app_id, key_ciphertext, key_iv from bank_credential where user_id = ?').get(userId) as
    CredentialRow | undefined;

const countCredentials = (sqlite: DatabaseSync) =>
  (sqlite.prepare('select count(*) as n from bank_credential').get() as { n: number }).n;

const stored = (body: string) => ({ method: 'PUT', headers: { 'content-type': 'application/json', cookie: body } });

test('without the instance secret the status is disabled and nothing can be stored', async () => {
  const { request, sqlite, signUp } = createTestApp();
  const { userId, cookie } = await signUp();

  const status = await request('/api/bank-sync/credentials', { headers: { cookie } });
  assert.equal(status.status, 200);
  assert.deepEqual(await status.json(), { enabled: false, configured: false, appId: null });

  const res = await request('/api/bank-sync/credentials', {
    ...stored(cookie),
    body: JSON.stringify({ appId: crypto.randomUUID(), privateKey: await rsaPem() }),
  });
  assert.equal(res.status, 503);
  assert.equal(((await res.json()) as { code: string }).code, 'bank_sync_not_configured');
  assert.equal(credentialRow(sqlite, userId), undefined);
});

test('an instance secret that is not 32 bytes of base64 counts as absent, never as a 500 (S2)', async () => {
  for (const malformed of ['c2hvcnQ=', 'not base64 at all!']) {
    const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: malformed });
    const { userId, cookie } = await signUp();

    const status = await request('/api/bank-sync/credentials', { headers: { cookie } });
    assert.deepEqual(await status.json(), { enabled: false, configured: false, appId: null });

    const res = await request('/api/bank-sync/credentials', {
      ...stored(cookie),
      body: JSON.stringify({ appId: crypto.randomUUID(), privateKey: await rsaPem() }),
    });
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as { code: string }).code, 'bank_sync_not_configured');
    assert.equal(credentialRow(sqlite, userId), undefined);
  }
});

test('a valid key is stored sealed, and the status only says that it is there (S1, S2)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  const appId = crypto.randomUUID();
  const pem = await rsaPem();

  const saved = await request('/api/bank-sync/credentials', {
    ...stored(cookie),
    body: JSON.stringify({ appId, privateKey: pem }),
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(await saved.json(), { enabled: true, configured: true, appId });

  const status = await request('/api/bank-sync/credentials', { headers: { cookie } });
  assert.equal(status.status, 200);
  const body = (await status.json()) as { enabled: boolean; configured: boolean; appId: string };
  assert.deepEqual(body, { enabled: true, configured: true, appId });
  // The route never carries the key back, in any field.
  assert.ok(!JSON.stringify(body).includes('PRIVATE KEY'));

  const row = credentialRow(sqlite, userId)!;
  assert.equal(row.app_id, appId);
  assert.ok(!row.key_ciphertext.includes('PRIVATE KEY'));
  assert.notEqual(row.key_ciphertext, pem);
  assert.equal(Uint8Array.from(atob(row.key_iv), (char) => char.charCodeAt(0)).length, 12);
  // Sealed under the instance secret, with the owner as AAD, so the key can be used later and
  // only for this user.
  const key = await aesKeyFrom(BANK_KEY);
  assert.equal(await decrypt({ ciphertext: row.key_ciphertext, iv: row.key_iv }, userId, key), pem.trim());
  await assert.rejects(decrypt({ ciphertext: row.key_ciphertext, iv: row.key_iv }, 'someone-else', key));
});

test('a refused key leaves the stored credential exactly as it was', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  const appId = crypto.randomUUID();
  await request('/api/bank-sync/credentials', {
    ...stored(cookie),
    body: JSON.stringify({ appId, privateKey: await rsaPem() }),
  });
  const before = credentialRow(sqlite, userId)!;

  const cases: Array<[name: string, body: unknown, status: number, code: string]> = [
    ['a key that is not a PEM', { appId: crypto.randomUUID(), privateKey: 'hello' }, 400, 'bank_key_invalid'],
    ['a key that is not RSA', { appId: crypto.randomUUID(), privateKey: await ecPem() }, 400, 'bank_key_invalid'],
    [
      'a PEM past the size cap',
      { appId: crypto.randomUUID(), privateKey: `${await rsaPem()}${'x'.repeat(MAX_PRIVATE_KEY_CHARS)}` },
      400,
      'invalid_input',
    ],
    ['an app id that is not a UUID', { appId: 'my-app', privateKey: await rsaPem() }, 400, 'invalid_input'],
  ];

  for (const [name, body, status, code] of cases) {
    const res = await request('/api/bank-sync/credentials', { ...stored(cookie), body: JSON.stringify(body) });
    assert.equal(res.status, status, name);
    assert.equal(((await res.json()) as { code: string }).code, code, name);
  }
  assert.deepEqual(credentialRow(sqlite, userId), before);
});

test('saving again replaces the credential instead of adding a second one', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();

  await request('/api/bank-sync/credentials', {
    ...stored(cookie),
    body: JSON.stringify({ appId: first, privateKey: await rsaPem() }),
  });
  await request('/api/bank-sync/credentials', {
    ...stored(cookie),
    body: JSON.stringify({ appId: second, privateKey: await rsaPem() }),
  });

  assert.equal(countCredentials(sqlite), 1);
  const status = await request('/api/bank-sync/credentials', { headers: { cookie } });
  assert.deepEqual(await status.json(), { enabled: true, configured: true, appId: second });
  assert.equal(credentialRow(sqlite, userId)!.app_id, second);
});

test('one user can neither read nor delete another user\u2019s credential (S10)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const ana = await signUp('ana@example.com');
  const bob = await signUp('bob@example.com');
  const appId = crypto.randomUUID();
  await request('/api/bank-sync/credentials', {
    ...stored(ana.cookie),
    body: JSON.stringify({ appId, privateKey: await rsaPem() }),
  });

  const bobStatus = await request('/api/bank-sync/credentials', { headers: { cookie: bob.cookie } });
  const bobBody = (await bobStatus.json()) as { configured: boolean; appId: string | null };
  assert.deepEqual(bobBody, { enabled: true, configured: false, appId: null });
  assert.ok(!JSON.stringify(bobBody).includes(appId));

  const bobDelete = await request('/api/bank-sync/credentials', { method: 'DELETE', headers: { cookie: bob.cookie } });
  assert.equal(bobDelete.status, 200);
  assert.deepEqual(credentialRow(sqlite, ana.userId)?.app_id, appId);

  const anaStatus = await request('/api/bank-sync/credentials', { headers: { cookie: ana.cookie } });
  assert.deepEqual(await anaStatus.json(), { enabled: true, configured: true, appId });
});

test('a guest cannot store a credential', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  sqlite.exec('update user set is_anonymous = 1');

  const res = await request('/api/bank-sync/credentials', {
    ...stored(cookie),
    body: JSON.stringify({ appId: crypto.randomUUID(), privateKey: await rsaPem() }),
  });
  assert.equal(res.status, 403);
  assert.equal(((await res.json()) as { code: string }).code, 'guest_not_allowed');
  assert.equal(credentialRow(sqlite, userId), undefined);
});

test('deleting removes the credential, and deleting nothing is not an error', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  await request('/api/bank-sync/credentials', {
    ...stored(cookie),
    body: JSON.stringify({ appId: crypto.randomUUID(), privateKey: await rsaPem() }),
  });

  const removed = await request('/api/bank-sync/credentials', { method: 'DELETE', headers: { cookie } });
  assert.equal(removed.status, 200);
  // Nothing was stored, so no consent existed to revoke.
  assert.deepEqual(await removed.json(), {
    enabled: true,
    configured: false,
    appId: null,
    revoked: true,
    validUntil: null,
  });
  assert.equal(credentialRow(sqlite, userId), undefined);

  const again = await request('/api/bank-sync/credentials', { method: 'DELETE', headers: { cookie } });
  assert.equal(again.status, 200);
});
