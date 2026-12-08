import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultRegistrationMode, generateInviteToken, hashInviteToken, inviteStatus } from './invite-rules.ts'

const now = new Date('2026-12-06T12:00:00.000Z')

test('inviteStatus derives lifecycle with revoked > expired > used_up > active precedence', () => {
  assert.equal(
    inviteStatus({ maxUses: 5, usesCount: 2, expiresAt: new Date('2026-12-07T00:00:00.000Z'), revokedAt: null }, now),
    'active',
  )
  assert.equal(
    inviteStatus({ maxUses: null, usesCount: 99, expiresAt: null, revokedAt: null }, now),
    'active',
  )
  assert.equal(
    inviteStatus({ maxUses: 2, usesCount: 2, expiresAt: null, revokedAt: null }, now),
    'used_up',
  )
  assert.equal(
    inviteStatus({ maxUses: 5, usesCount: 5, expiresAt: new Date('2026-12-06T12:00:00.000Z'), revokedAt: null }, now),
    'expired',
  )
  assert.equal(
    inviteStatus(
      {
        maxUses: 1,
        usesCount: 1,
        expiresAt: new Date('2026-12-01T00:00:00.000Z'),
        revokedAt: new Date('2026-12-05T00:00:00.000Z'),
      },
      now,
    ),
    'revoked',
  )
})

test('defaultRegistrationMode uses invite_only when an env invite code exists, otherwise open', () => {
  assert.equal(defaultRegistrationMode(false), 'open')
  assert.equal(defaultRegistrationMode(true), 'invite_only')
})

test('generateInviteToken produces URL-safe unique tokens and hashInviteToken hashes deterministically', async () => {
  const a = generateInviteToken()
  const b = generateInviteToken()
  assert.notEqual(a, b)
  assert.match(a, /^[A-Za-z0-9_-]{32}$/)

  const hashA = await hashInviteToken(a)
  const hashATrimmed = await hashInviteToken(`  ${a}  `)
  const hashB = await hashInviteToken(b)
  assert.equal(hashA, hashATrimmed)
  assert.notEqual(hashA, hashB)
  assert.match(hashA, /^[0-9a-f]{64}$/)
})
