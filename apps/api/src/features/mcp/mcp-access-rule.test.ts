import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksMcp } from './mcp-access-rule.ts';

test('a guest may not reach the tools', () => {
  assert.equal(blocksMcp({ isAnonymous: true }), true);
});

test('an account may', () => {
  assert.equal(blocksMcp({ isAnonymous: false }), false);
  // The column is nullable, so a row without it is a normal account.
  assert.equal(blocksMcp({ isAnonymous: null }), false);
  assert.equal(blocksMcp({}), false);
});

test('a user that no longer exists owns nothing, so its token is stale', () => {
  assert.equal(blocksMcp(undefined), true);
});

test('a banned account may not, until its ban expires', () => {
  const now = new Date('2026-01-10T00:00:00Z');
  assert.equal(blocksMcp({ banned: true }, now), true);
  assert.equal(blocksMcp({ banned: true, banExpires: null }, now), true);
  assert.equal(blocksMcp({ banned: true, banExpires: new Date('2026-01-10T00:00:01Z') }, now), true);
  // Better Auth lifts a ban strictly after its expiry, so the exact instant is still banned.
  assert.equal(blocksMcp({ banned: true, banExpires: now }, now), true);
  // The row keeps `banned` until the next sign-in clears it.
  assert.equal(blocksMcp({ banned: true, banExpires: new Date('2026-01-09T23:59:59Z') }, now), false);
  assert.equal(blocksMcp({ banned: false }, now), false);
  assert.equal(blocksMcp({ banned: null }, now), false);
});
