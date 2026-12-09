import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BANK_KEY,
  connectCredentials,
  connectionRows,
  happyProvider,
  json,
  linkRows,
  sessionOf,
  startConnection,
  stubProvider,
} from '../../test/bank-sync-provider.ts'
import { createTestApp } from '../../test/app.ts'

// S10: reading the user's own bank connections, and removing one with its links.

test('the connection list shows only the caller’s own, with its links (S10)', async () => {
  const { request, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const ana = await signUp('ana@example.com')
  const bob = await signUp('bob@example.com')
  await connectCredentials(request, ana.cookie)
  await connectCredentials(request, bob.cookie)
  const provider = stubProvider(
    happyProvider(() => sessionOf('session-1', [{ hash: 'hash-a', uid: 'uid-a', iban: 'ES9121000418450200051332', name: 'Ana' }])),
  )
  try {
    const { state } = await startConnection(request, ana.cookie, provider)
    await request(`/api/bank-sync/callback?code=c1&state=${state}`, { headers: { cookie: ana.cookie } })

    const mine = (await (await request('/api/bank-sync/connections', { headers: { cookie: ana.cookie } })).json()) as {
      aspspName: string
      status: string
      links: { id: string; displayName: string | null; ibanLast4: string | null; currency: string; productId: string | null }[]
    }[]
    assert.equal(mine.length, 1)
    assert.equal(mine[0]!.aspspName, 'Banco Santander')
    assert.equal(mine[0]!.status, 'active')
    assert.deepEqual(mine[0]!.links, [{ id: mine[0]!.links[0]!.id, ibanLast4: '1332', currency: 'EUR', productId: null, displayName: 'Ana' }])

    const theirs = await request('/api/bank-sync/connections', { headers: { cookie: bob.cookie } })
    assert.deepEqual(await theirs.json(), [])
  } finally {
    provider.restore()
  }
})

test('removing a connection revokes its session and deletes its links, and nobody else’s (S10)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const ana = await signUp('ana@example.com')
  const bob = await signUp('bob@example.com')
  await connectCredentials(request, ana.cookie)
  await connectCredentials(request, bob.cookie)
  const provider = stubProvider(
    happyProvider(() => sessionOf('session-1', [{ hash: 'hash-a', uid: 'uid-a', iban: 'ES9121000418450200051332', name: 'Ana' }])),
  )
  try {
    const { state } = await startConnection(request, ana.cookie, provider)
    await request(`/api/bank-sync/callback?code=c1&state=${state}`, { headers: { cookie: ana.cookie } })
    const [row] = connectionRows(sqlite)

    const foreign = await request(`/api/bank-sync/connections/${row!.id}`, { method: 'DELETE', headers: { cookie: bob.cookie } })
    assert.equal(foreign.status, 404)
    assert.equal(((await foreign.json()) as { code: string }).code, 'bank_connection_not_found')
    assert.equal(connectionRows(sqlite).length, 1)

    const removed = await request(`/api/bank-sync/connections/${row!.id}`, { method: 'DELETE', headers: { cookie: ana.cookie } })
    assert.equal(removed.status, 200)
    assert.deepEqual(connectionRows(sqlite), [])
    assert.deepEqual(linkRows(sqlite), [])
    assert.deepEqual(provider.of('/sessions/session-1').map((call) => call.method), ['DELETE'])
  } finally {
    provider.restore()
  }
})

test('removing a connection says the consent stayed when the provider fails to revoke it (R4)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider((call) =>
    call.method === 'DELETE' ? json({ error: 'NOT_FOUND' }, 404) : happyProvider(() => sessionOf('session-1', []))(call),
  )
  try {
    const { state } = await startConnection(request, cookie, provider)
    await request(`/api/bank-sync/callback?code=c1&state=${state}`, { headers: { cookie } })
    const [row] = connectionRows(sqlite)
    const res = await request(`/api/bank-sync/connections/${row!.id}`, { method: 'DELETE', headers: { cookie } })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { id: row!.id, revoked: false })
    assert.deepEqual(connectionRows(sqlite), [])
  } finally {
    provider.restore()
  }
})

test('a failed revoke logs the route template, never the session id (R1-001)', async (t) => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider((call) =>
    call.method === 'DELETE'
      ? json({ error: 'INTERNAL_ERROR', message: 'session store unavailable' }, 500)
      : happyProvider(() => sessionOf('session-1', []))(call),
  )
  const log = t.mock.method(console, 'error', () => {})
  try {
    const { state } = await startConnection(request, cookie, provider)
    await request(`/api/bank-sync/callback?code=c1&state=${state}`, { headers: { cookie } })
    const [row] = connectionRows(sqlite)
    const res = await request(`/api/bank-sync/connections/${row!.id}`, { method: 'DELETE', headers: { cookie } })
    assert.deepEqual(await res.json(), { id: row!.id, revoked: false })

    const events = log.mock.calls.map((call) => JSON.parse(String(call.arguments[0])) as Record<string, unknown>)
    const providerError = events.find((event) => event.event === 'bank_sync.provider_error')
    assert.equal(providerError?.method, 'DELETE')
    assert.equal(providerError?.route, '/sessions/:id')
    assert.equal(providerError?.path, undefined, 'the concrete path carries the session id')
    assert.ok(!JSON.stringify(log.mock.calls).includes('session-1'), 'no session id reaches a log')
  } finally {
    provider.restore()
  }
})

test('a revoke that cannot read the key still removes the rows and says the consent stayed (R4)', async (t) => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider(happyProvider(() => sessionOf('session-1', [])))
  const log = t.mock.method(console, 'error', () => {})
  try {
    const { state } = await startConnection(request, cookie, provider)
    await request(`/api/bank-sync/callback?code=c1&state=${state}`, { headers: { cookie } })
    const [row] = connectionRows(sqlite)
    // The key goes first: the session can no longer be revoked, and the rows still go.
    const removed = await request('/api/bank-sync/credentials', { method: 'DELETE', headers: { cookie } })
    assert.equal(removed.status, 200)

    const res = await request(`/api/bank-sync/connections/${row!.id}`, { method: 'DELETE', headers: { cookie } })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { id: row!.id, revoked: false })
    assert.deepEqual(connectionRows(sqlite), [])
    assert.deepEqual(provider.of('/sessions/session-1'), [], 'nothing is sent without a readable key')
    assert.ok(
      log.mock.calls.some(
        (call) => (JSON.parse(String(call.arguments[0])) as { event: string }).event === 'bank_sync.session_revoke_failed',
      ),
    )
    assert.ok(!JSON.stringify(log.mock.calls).includes('session-1'), 'no session id reaches a log')
  } finally {
    provider.restore()
  }
})
