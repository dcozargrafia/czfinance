import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import './test/ts-imports.ts';

const { default: app } = await import('./index.ts');
const { AppError, errorMessage, found } = await import('./shared/errors.ts');

test('GET /api/auth-config succeeds without DB or auth bootstrap context', async () => {
  // Pass an empty env (no DB, no BETTER_AUTH_SECRET): publicRoutes must not run bootstrap middleware.
  const res = await app.request(new Request('https://app.test/api/auth-config'), undefined, {} as CloudflareBindings);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    passwordReset: false,
    registrationMode: 'open',
    demoEnabled: true,
    needsSetup: false,
  });
});

test('shared/errors.ts has zero Hono imports and preserves AppError contract', () => {
  const errorsSource = fs.readFileSync(path.resolve(import.meta.dirname, 'shared/errors.ts'), 'utf8');
  assert.equal(/\bhono\b/.test(errorsSource), false, 'shared/errors.ts must not import hono');

  const err = new AppError('not_found', 404);
  assert.equal(err.code, 'not_found');
  assert.equal(err.status, 404);
  assert.equal(typeof errorMessage('not_found', 'en'), 'string');
  assert.throws(() => found(undefined, 'product_not_found'), { code: 'product_not_found', status: 404 });
});
