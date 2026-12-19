import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  connectionRows,
  fromBase64url,
  happyProvider,
  json,
  jsonOfBase64url,
  keys,
  sessionOf,
  stored,
  stubProvider,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

const { aesKeyFrom, decrypt } = await import('../../shared/aes-gcm.ts');

// S1/S2/S3: the bank list and the start of a consent, always with the user's own credentials.

test('the bank list comes from the user’s own credentials, with its consent limit (S1, S3)', async () => {
  const { request, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])));
  try {
    const res = await request('/api/bank-sync/aspsps', { headers: { cookie } });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), [
      {
        name: 'Banco Santander',
        country: 'ES',
        logo: 'https://cdn.enablebanking.com/santander.png',
        maxConsentDays: 180,
      },
      { name: 'Openbank', country: 'ES', logo: null, maxConsentDays: 180 },
    ]);
    // The country defaults to Spain and the endpoint asks for account information only.
    assert.deepEqual(provider.paths(), ['GET /aspsps']);
    assert.equal(provider.calls[0]!.path, '/aspsps');
  } finally {
    provider.restore();
  }
});

test('the JWT is signed with the caller’s own key, for this API and this application (S1, S2)', async () => {
  const { request, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const ana = await signUp('ana@example.com');
  const bob = await signUp('bob@example.com');
  await connectCredentials(request, ana.cookie, '11111111-1111-4111-8111-111111111111');
  await connectCredentials(request, bob.cookie, '22222222-2222-4222-8222-222222222222');
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])));
  const now = Date.parse('2026-12-08T10:00:00Z');
  mock.timers.enable({ apis: ['Date'], now });
  try {
    for (const [who, appId] of [
      [ana, '11111111-1111-4111-8111-111111111111'],
      [bob, '22222222-2222-4222-8222-222222222222'],
    ] as const) {
      const res = await request('/api/bank-sync/aspsps', { headers: { cookie: who.cookie } });
      assert.equal(res.status, 200);
      const token = provider.of('/aspsps').at(-1)!.token;
      const [header, payload, signature] = token.split('.') as [string, string, string];
      assert.deepEqual(jsonOfBase64url(header), { typ: 'JWT', alg: 'RS256', kid: appId });
      assert.deepEqual(jsonOfBase64url(payload), {
        iss: 'enablebanking.com',
        aud: 'api.enablebanking.com',
        iat: Math.floor(now / 1000),
        exp: Math.floor(now / 1000) + 3600,
      });
      const { publicKey } = await keys();
      assert.equal(
        await crypto.subtle.verify(
          'RSASSA-PKCS1-v1_5',
          publicKey,
          fromBase64url(signature),
          new TextEncoder().encode(`${header}.${payload}`),
        ),
        true,
        'the signature verifies against the uploaded key',
      );
    }
  } finally {
    mock.timers.reset();
    provider.restore();
  }
});

test('a stored key opens only with its owner as additional data, at the route level (S2, S10)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const ana = await signUp('ana@example.com');
  const bob = await signUp('bob@example.com');
  await connectCredentials(request, ana.cookie);
  await connectCredentials(request, bob.cookie);

  const row = sqlite
    .prepare('select key_ciphertext, key_iv from bank_credential where user_id = ?')
    .get(ana.userId) as { key_ciphertext: string; key_iv: string };
  const key = await aesKeyFrom(BANK_KEY);
  const { pem } = await keys();
  assert.equal(await decrypt({ ciphertext: row.key_ciphertext, iv: row.key_iv }, ana.userId, key), pem.trim());
  await assert.rejects(decrypt({ ciphertext: row.key_ciphertext, iv: row.key_iv }, bob.userId, key));
});

test('a user with no credential cannot list banks, and nothing is fetched (S1)', async () => {
  const { request, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])));
  try {
    const res = await request('/api/bank-sync/aspsps', { headers: { cookie } });
    assert.equal(res.status, 409);
    assert.equal(((await res.json()) as { code: string }).code, 'bank_credentials_missing');
    assert.deepEqual(provider.paths(), []);
  } finally {
    provider.restore();
  }
});

test('without the instance secret the bank list is off and nothing is fetched', async () => {
  const { request, signUp } = createTestApp();
  const { cookie } = await signUp();
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])));
  try {
    const res = await request('/api/bank-sync/aspsps', { headers: { cookie } });
    assert.equal(res.status, 503);
    assert.equal(((await res.json()) as { code: string }).code, 'bank_sync_not_configured');
    assert.deepEqual(provider.paths(), []);
  } finally {
    provider.restore();
  }
});

test('a provider failure is a 502 that carries no provider text and no token (S1)', async () => {
  const { request, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  const provider = stubProvider(() =>
    json({ error: 'INTERNAL_ERROR', message: 'account ES00 1234 is locked', code: 500 }, 500),
  );
  try {
    const res = await request('/api/bank-sync/aspsps', { headers: { cookie } });
    assert.equal(res.status, 502);
    const body = (await res.json()) as { code: string; message: string };
    assert.equal(body.code, 'bank_provider_error');
    const text = JSON.stringify(body);
    for (const secret of ['account ES00 1234', 'INTERNAL_ERROR', 'Bearer', 'eyJ']) {
      assert.ok(!text.includes(secret), `the failure response carries ${secret}`);
    }
  } finally {
    provider.restore();
  }
});

test(
  'a provider that never answers is bounded by a timeout and reads as a provider error (R4)',
  { timeout: 5_000 },
  async (t) => {
    const { request, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
    const { cookie } = await signUp();
    await connectCredentials(request, cookie);
    // The bound is what is under test, not fifteen seconds of real wait: the signal is already
    // aborted when the stub sees it, so the call fails the way an expired request does.
    const timeouts = t.mock.method(AbortSignal, 'timeout', (ms: number) => {
      assert.equal(ms, 15_000);
      const controller = new AbortController();
      controller.abort(new DOMException('Timed out', 'TimeoutError'));
      return controller.signal;
    });
    const log = t.mock.method(console, 'error', () => {});
    const provider = stubProvider((call) => {
      call.signal?.throwIfAborted();
      return new Promise<Response>(() => {});
    });
    try {
      const res = await request('/api/bank-sync/aspsps', { headers: { cookie } });
      assert.equal(res.status, 502);
      assert.equal(((await res.json()) as { code: string }).code, 'bank_provider_error');
      assert.equal(timeouts.mock.callCount(), 1);
      assert.deepEqual(
        log.mock.calls.map((call) => (JSON.parse(String(call.arguments[0])) as { event: string }).event),
        ['bank_sync.provider_error'],
      );
    } finally {
      provider.restore();
    }
  },
);

test('a body that aborts after its headers is a provider error, never a 500 (R3-001)', async (t) => {
  const { request, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  // The headers arrive within the bound and the body then dies the way an expired request does.
  const provider = stubProvider(
    () =>
      new Response(
        new ReadableStream({
          start: (controller) => controller.error(new DOMException('The operation timed out.', 'TimeoutError')),
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
  );
  const log = t.mock.method(console, 'error', () => {});
  try {
    const res = await request('/api/bank-sync/aspsps', { headers: { cookie } });
    assert.equal(res.status, 502);
    assert.equal(((await res.json()) as { code: string }).code, 'bank_provider_error');
    assert.deepEqual(
      log.mock.calls.map((call) => (JSON.parse(String(call.arguments[0])) as { event: string }).event),
      ['bank_sync.provider_error'],
    );
  } finally {
    provider.restore();
  }
});

test('connecting stores a single-use state and asks the provider for an auth URL (S3)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await signUp();
  await connectCredentials(request, cookie);
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])));
  const now = Date.parse('2026-12-08T10:00:00Z');
  mock.timers.enable({ apis: ['Date'], now });
  try {
    const res = await request(
      '/api/bank-sync/connections',
      stored(cookie, { aspspName: 'Banco Santander', country: 'ES' }),
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(body), ['url']);
    assert.ok(String(body.url).startsWith('https://bank.example/authorize?state='));

    const [row] = connectionRows(sqlite);
    assert.equal(row!.user_id, userId);
    assert.equal(row!.aspsp_name, 'Banco Santander');
    assert.equal(row!.aspsp_country, 'ES');
    assert.equal(row!.status, 'pending');
    assert.equal(row!.session_id, null);
    const state = row!.auth_state!;
    assert.ok(state.length >= 16);

    const auth = provider.of('/auth')[0]!;
    assert.deepEqual(auth.body, {
      access: { valid_until: '2027-06-06T10:00:00.000Z' },
      aspsp: { name: 'Banco Santander', country: 'ES' },
      state,
      redirect_url: 'https://app.test/api/bank-sync/callback',
      psu_type: 'personal',
    });
    // The state travels in the provider's URL, which is the browser's own; nothing else leaves.
    assert.equal(Object.keys(body).length, 1);
  } finally {
    mock.timers.reset();
    provider.restore();
  }
});

test('a bank the provider does not list is refused, and no pending connection stays behind', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])));
  try {
    const res = await request(
      '/api/bank-sync/connections',
      stored(cookie, { aspspName: 'Bank of Nowhere', country: 'ES' }),
    );
    assert.equal(res.status, 404);
    assert.equal(((await res.json()) as { code: string }).code, 'bank_not_found');
    assert.deepEqual(connectionRows(sqlite), []);
    assert.deepEqual(provider.of('/auth'), []);
  } finally {
    provider.restore();
  }
});

test('a guest cannot connect a bank', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { cookie } = await signUp();
  await connectCredentials(request, cookie);
  sqlite.exec('update user set is_anonymous = 1');
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])));
  try {
    const res = await request(
      '/api/bank-sync/connections',
      stored(cookie, { aspspName: 'Banco Santander', country: 'ES' }),
    );
    assert.equal(res.status, 403);
    assert.equal(((await res.json()) as { code: string }).code, 'guest_not_allowed');
    assert.deepEqual(connectionRows(sqlite), []);
    assert.deepEqual(provider.paths(), []);
  } finally {
    provider.restore();
  }
});
