import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as m from '@dqfinance/i18n/messages';
import { authErrorMessage } from './auth-error.ts';

test('a 429 with no code reads in the language of the app', () => {
  assert.equal(authErrorMessage({ status: 429, message: 'Too many requests.' }), m.error_rate_limited());
});

test('a refusal with a code keeps the message the API translated', () => {
  const refusal = { status: 429, code: 'TOO_MANY_FAILED_SIGN_INS', message: 'Espera una hora.' };
  assert.equal(authErrorMessage(refusal), 'Espera una hora.');
});

test('a refusal with no message gets the generic one', () => {
  assert.equal(authErrorMessage({ status: 400 }), m.error_generic());
});
