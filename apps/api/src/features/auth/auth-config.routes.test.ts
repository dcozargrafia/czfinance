import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import type { AppEnv } from '../../app-env.ts';
import { authConfigRoutes } from './auth-config.routes.ts';

const app = new Hono<AppEnv>().route('/api/auth-config', authConfigRoutes);

const env = (bindings: object) => bindings as unknown as AppEnv['Bindings'];

test('the flag says whether a sender is configured', async () => {
  const off = await app.request('/api/auth-config', {}, env({}));
  assert.equal(off.status, 200);
  assert.deepEqual(await off.json(), {
    passwordReset: false,
    registrationMode: 'open',
    demoEnabled: true,
    needsSetup: false,
  });

  const on = await app.request(
    '/api/auth-config',
    {},
    env({ EMAIL_FROM: 'no-reply@app.test', RESEND_API_KEY: 'test-key' }),
  );
  assert.deepEqual(await on.json(), {
    passwordReset: true,
    registrationMode: 'open',
    demoEnabled: true,
    needsSetup: false,
  });
});

test('an env invite code defaults registrationMode to invite_only without exposing the secret', async () => {
  for (const SIGNUP_INVITE_CODE of [undefined, '', '   ']) {
    const res = await app.request('/api/auth-config', {}, env({ SIGNUP_INVITE_CODE }));
    assert.deepEqual(await res.json(), {
      passwordReset: false,
      registrationMode: 'open',
      demoEnabled: true,
      needsSetup: false,
    });
  }

  const gated = await app.request('/api/auth-config', {}, env({ SIGNUP_INVITE_CODE: 'shared-code' }));
  const body = await gated.json();
  assert.deepEqual(body, {
    passwordReset: false,
    registrationMode: 'invite_only',
    demoEnabled: true,
    needsSetup: false,
  });
  assert.equal(JSON.stringify(body).includes('shared-code'), false);
});
