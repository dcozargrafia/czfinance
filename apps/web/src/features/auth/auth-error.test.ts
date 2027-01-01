import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as m from '@dqfinance/i18n/messages';
import { overwriteGetLocale } from '@dqfinance/i18n/runtime';
import { authErrorMessage, TRANSLATED_BY_API, WORDED_HERE } from './auth-error.ts';

const API_SOURCE = new URL('../../../../api/src/', import.meta.url).pathname;

/** The string values of `const <name> = { … }`. */
function constantValues(source: string, name: string) {
  const body = new RegExp(`const ${name} = \\{([^}]*)\\}`).exec(source)?.[1];
  assert.ok(body, `${name} is not an object in the same file`);
  return [...body.matchAll(/: '(\w+)'/g)].map(([, value]) => value!);
}

/** The codes of every `APIError` the API throws, read from its source. A shape this cannot read fails. */
function codesThrownByApi() {
  const files = globSync('**/*.ts', { cwd: API_SOURCE }).filter((file) => !file.endsWith('.test.ts'));
  return files.flatMap((file) => {
    const source = readFileSync(API_SOURCE + file, 'utf8');
    return [...source.matchAll(/\bAPIError(?:\.\w+)?\(/g)].flatMap(({ index }) => {
      const call = source.slice(index, source.indexOf(';', index));
      const [, literal, constant] = /\bcode: (?:'(\w+)'|(\w+)\[)/.exec(call) ?? [];
      assert.ok(literal || constant, `cannot read the code of an APIError in ${file}: ${call}`);
      return literal ? [literal] : constantValues(source, constant!);
    });
  });
}

test('every code the API throws has its text here or is known to come translated', () => {
  const thrown = new Set(codesThrownByApi());
  assert.ok(thrown.has('PASSWORD_CONFIRMATION_MISSING'), 'the codes of a constant are read too');
  assert.deepEqual(
    [...thrown].filter((code) => !TRANSLATED_BY_API.has(code) && !WORDED_HERE.has(code)),
    [],
  );
  assert.deepEqual(
    [...TRANSLATED_BY_API].filter((code) => !thrown.has(code)),
    [],
    'the API no longer throws these',
  );
});

test("Better Auth's refusals read in the language of the app", (t) => {
  const inSpanish: [string, string][] = [
    ['BANNED_USER', 'Tu cuenta está bloqueada en este servidor. Habla con quien lo administra.'],
    ['CREDENTIAL_ACCOUNT_NOT_FOUND', 'Crea una cuenta para usar esto.'],
    ['INVALID_EMAIL', 'Ese correo no es válido. Revísalo.'],
    ['INVALID_EMAIL_OR_PASSWORD', 'El correo o la contraseña no son correctos.'],
    ['INVALID_PASSWORD', 'Esa contraseña no es correcta.'],
    ['INVALID_TOKEN', 'Este enlace no es válido o ya venció.'],
    ['PASSWORD_TOO_LONG', 'Esa contraseña es demasiado larga. Usa una más corta.'],
    ['PASSWORD_TOO_SHORT', 'Usa al menos 12 caracteres.'],
    ['UNAUTHORIZED', 'Tu sesión expiró. Inicia sesión de nuevo.'],
    ['USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', 'Ya existe una cuenta con ese correo. Usa otro.'],
    ['USER_NOT_FOUND', 'Esa cuenta ya no existe.'],
  ];
  t.after(() => overwriteGetLocale(() => 'en'));
  const message = 'The English of the library';
  for (const [code, text] of inSpanish) {
    overwriteGetLocale(() => 'es');
    assert.equal(authErrorMessage({ status: 400, code, message }), text);
    overwriteGetLocale(() => 'en');
    assert.notEqual(authErrorMessage({ status: 400, code, message }), text);
  }
});

test('a refusal with no code is worded by its status', () => {
  assert.equal(authErrorMessage({ status: 429, message: 'Too many requests.' }), m.error_rate_limited());
  assert.equal(authErrorMessage({ status: 401 }), m.error_unauthorized());
});

test('a refusal the API translated keeps its message', () => {
  const refusal = { status: 429, code: 'TOO_MANY_FAILED_SIGN_INS', message: 'Espera una hora.' };
  assert.equal(authErrorMessage(refusal), 'Espera una hora.');
});

test('an unknown refusal, or one with no message, gets the generic text', () => {
  assert.equal(authErrorMessage({ status: 403, code: 'INVALID_ORIGIN', message: 'Invalid origin' }), m.error_generic());
  assert.equal(authErrorMessage({ status: 400, message: 'In English' }), m.error_generic());
  assert.equal(authErrorMessage({ status: 400, code: 'DEMO_DISABLED' }), m.error_generic());
});
