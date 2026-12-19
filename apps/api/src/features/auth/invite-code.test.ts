import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptsInviteCode, inviteCodeFrom, superAdminEmailFrom } from './invite-code.ts';

test('inviteCodeFrom trims configured values and treats empty/blank as null', () => {
  assert.equal(inviteCodeFrom({}), null);
  assert.equal(inviteCodeFrom({ SIGNUP_INVITE_CODE: '' }), null);
  assert.equal(inviteCodeFrom({ SIGNUP_INVITE_CODE: '   ' }), null);
  assert.equal(inviteCodeFrom({ SIGNUP_INVITE_CODE: '  secret-123  ' }), 'secret-123');
});

test('superAdminEmailFrom normalizes casing and whitespace', () => {
  assert.equal(superAdminEmailFrom({}), null);
  assert.equal(superAdminEmailFrom({ SUPER_ADMIN_EMAIL: '  ' }), null);
  assert.equal(superAdminEmailFrom({ SUPER_ADMIN_EMAIL: ' Admin@App.Test ' }), 'admin@app.test');
});

test('acceptsInviteCode matches exact trimmed code and rejects mismatches', () => {
  assert.equal(acceptsInviteCode('secret-123', 'secret-123'), true);
  assert.equal(acceptsInviteCode('  secret-123  ', 'secret-123'), true);
  assert.equal(acceptsInviteCode('secret-124', 'secret-123'), false);
  assert.equal(acceptsInviteCode('secret-12', 'secret-123'), false);
  assert.equal(acceptsInviteCode('', 'secret-123'), false);
  assert.equal(acceptsInviteCode(undefined, 'secret-123'), false);
  assert.equal(acceptsInviteCode(123, '123'), false);
});
