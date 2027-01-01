import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createNonce, SECURITY_HEADERS, withSecurityHeaders } from './security-headers.ts';

const POLICY = 'Content-Security-Policy-Report-Only';
const page = () => new Response('<p>', { headers: { 'content-type': 'text/html; charset=utf-8' } });

test('an answer keeps its status, body and cookies, and gets every header', async () => {
  const answer = new Response('{}', { status: 401, headers: { 'content-type': 'application/json' } });
  answer.headers.append('set-cookie', 'a=1');
  answer.headers.append('set-cookie', 'b=2');
  const secured = withSecurityHeaders(answer, 'n');

  assert.equal(secured.status, 401);
  assert.equal(await secured.text(), '{}');
  assert.deepEqual(secured.headers.getSetCookie(), ['a=1', 'b=2']);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) assert.equal(secured.headers.get(name), value);
  assert.equal(secured.headers.get(POLICY), null);
});

test('an answer whose headers cannot change is copied', () => {
  const secured = withSecurityHeaders(Response.redirect('https://app.test/sign-in'));
  assert.equal(secured.status, 302);
  assert.equal(secured.headers.get('location'), 'https://app.test/sign-in');
  assert.equal(secured.headers.get('X-Frame-Options'), 'DENY');
});

test('a page gets the policy with its own nonce, and none without one', () => {
  assert.match(withSecurityHeaders(page(), 'abc').headers.get(POLICY) ?? '', /script-src 'self' 'nonce-abc'/);
  assert.equal(withSecurityHeaders(page()).headers.get(POLICY), null);
});

test('a nonce is 16 random bytes', () => {
  assert.match(createNonce(), /^[A-Za-z0-9+/]{22}==$/);
  assert.notEqual(createNonce(), createNonce());
});

test('the static files get the same headers as the Worker', () => {
  const file = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
  const [pattern, ...lines] = file.split('\n').filter((line) => line.trim() && !line.startsWith('#'));
  assert.equal(pattern, '/*');
  assert.deepEqual(
    lines.map((line) => line.trim()),
    Object.entries(SECURITY_HEADERS).map(([name, value]) => `${name}: ${value}`),
  );
});
