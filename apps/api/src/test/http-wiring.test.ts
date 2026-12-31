import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { z } from 'zod';
import { createTestApp } from './app.ts';

const { AppError, coerceQuery, errorMessage, onError, queryParams } = await import('../shared/http.ts');

const PROTECTED_ROUTES: Array<[method: string, path: string]> = [
  ['GET', '/api/settings'],
  ['POST', '/api/onboarding'],
  ['GET', '/api/accounts'],
  ['GET', '/api/balances'],
  ['GET', '/api/categories'],
  ['GET', '/api/transactions'],
  ['GET', '/api/transactions/page'],
  ['GET', '/api/transfers'],
  ['GET', '/api/transfers/page'],
  ['GET', '/api/documents'],
  ['GET', '/api/balance-adjustments'],
  ['GET', '/api/balance-adjustments/any/correction'],
  ['PATCH', '/api/balance-adjustments/any'],
  ['GET', '/api/recurring-expenses'],
  ['GET', '/api/recurring-transfers'],
  ['GET', '/api/calendar'],
  ['GET', '/api/incomes'],
  ['GET', '/api/spending/forecast'],
  ['GET', '/api/card-statements/cycles'],
  ['GET', '/api/webhooks'],
  ['GET', '/api/bank-sync/credentials'],
  ['GET', '/api/budgets'],
  ['GET', '/api/push-subscriptions/public-key'],
  ['POST', '/api/demo'],
];

test('unauthenticated requests to protected /api/* routes return 401 unauthorized with localized message', async () => {
  const { request } = createTestApp();

  for (const [method, path] of PROTECTED_ROUTES) {
    const res = await request(path, { method, headers: { 'accept-language': 'es' } });
    assert.equal(res.status, 401, `${method} ${path} should return 401`);
    const body = (await res.json()) as { code: string; message: string };
    assert.equal(body.code, 'unauthorized', `${method} ${path} should return unauthorized code`);
    assert.equal(body.message, errorMessage('unauthorized', 'es'));
  }
});

test('GET /api/auth-config is publicly accessible without a session', async () => {
  const { request } = createTestApp();
  const res = await request('/api/auth-config');
  assert.equal(res.status, 200);
  const body = (await res.json()) as { passwordReset: boolean };
  assert.equal(typeof body.passwordReset, 'boolean');
});

test('POST /api/onboarding creates settings, currencies, starter categories, and cash wallet, then rejects duplicates', async () => {
  const { request, sqlite, signUp } = createTestApp();
  const { userId, cookie } = await signUp('onboard@example.com');

  const payload = {
    country: 'co',
    locale: 'es',
    timezone: 'America/Bogota',
    primaryCurrency: 'COP',
    currencies: ['USD'],
  };

  const first = await request('/api/onboarding', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(payload),
  });
  assert.equal(first.status, 201);
  const { settings } = (await first.json()) as {
    settings: {
      country: string;
      locale: string;
      timezone: string;
      primaryCurrency: string;
      currencies: string[];
    };
  };
  assert.equal(settings.country, 'CO');
  assert.equal(settings.locale, 'es');
  assert.equal(settings.primaryCurrency, 'COP');
  assert.deepEqual(settings.currencies.sort(), ['COP', 'USD']);

  const walletCount = sqlite.prepare(`select count(*) as n from cash_wallet where user_id = ?`).get(userId) as {
    n: number;
  };
  const categoryCount = sqlite.prepare(`select count(*) as n from category where user_id = ?`).get(userId) as {
    n: number;
  };
  assert.equal(walletCount.n, 1);
  assert.ok(categoryCount.n > 0);

  // Duplicate onboarding is rejected with 409 already_onboarded.
  const second = await request('/api/onboarding', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(payload),
  });
  assert.equal(second.status, 409);
  const err = (await second.json()) as { code: string };
  assert.equal(err.code, 'already_onboarded');

  // Invalid timezone is rejected with 400 invalid_input.
  const invalid = await request('/api/onboarding', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ ...payload, timezone: 'Mars/Olympus' }),
  });
  assert.equal(invalid.status, 400);
  const invalidBody = (await invalid.json()) as { code: string; issues: unknown[] };
  assert.equal(invalidBody.code, 'invalid_input');
  assert.ok(Array.isArray(invalidBody.issues) && invalidBody.issues.length > 0);
});

test('queryParams coerces optional, nullable, and defaulted numbers/booleans and rejects invalid inputs or arrays', async () => {
  const schema = z.object({
    limit: z.number().int().min(1).default(20),
    page: z.number().int().nullable().optional(),
    pending: z.boolean().optional(),
    includeSystem: z.boolean().default(false),
    q: z.string().optional(),
  });

  const mini = new Hono<{ Variables: { locale: 'en' | 'es' } }>()
    .use(async (c, next) => {
      c.set('locale', 'en');
      await next();
    })
    .get('/items', queryParams(schema), (c) => c.json(c.req.valid('query')))
    .onError(onError);

  const ok = await mini.request('/items?limit=5&page=2&pending=true&includeSystem=false&q=coffee');
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), {
    limit: 5,
    page: 2,
    pending: true,
    includeSystem: false,
    q: 'coffee',
  });

  const defaults = await mini.request('/items');
  assert.equal(defaults.status, 200);
  assert.deepEqual(await defaults.json(), { limit: 20, includeSystem: false });

  const badNum = await mini.request('/items?limit=abc');
  assert.equal(badNum.status, 400);
  assert.equal(((await badNum.json()) as { code: string }).code, 'invalid_input');

  const badBool = await mini.request('/items?pending=yes');
  assert.equal(badBool.status, 400);
  assert.equal(((await badBool.json()) as { code: string }).code, 'invalid_input');

  // Repeated array values are rejected rather than silently truncated.
  assert.throws(
    () => coerceQuery(schema, { limit: ['1', '2'] }),
    (err: unknown) => err instanceof AppError && err.code === 'invalid_input' && err.status === 400,
  );
});
