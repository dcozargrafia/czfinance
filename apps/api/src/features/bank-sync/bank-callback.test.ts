import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BANK_KEY,
  connectCredentials,
  connectionRows,
  happyProvider,
  stored,
  json,
  linkRows,
  redirectPath,
  seedProduct,
  sessionOf,
  startConnection,
  stubProvider,
} from '../../test/bank-sync-provider.ts'
import { createTestApp } from '../../test/app.ts'

// S2/S4: the callback that turns a bank authorization into a connection and its account links.

test('the callback activates the connection and stores each account with its last 4 (S4)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { userId, cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider(
    happyProvider(() =>
      sessionOf('session-1', [
        { hash: 'hash-a', uid: 'uid-a', iban: 'ES9121000418450200051332', name: 'Ana García' },
        { hash: 'hash-b', uid: 'uid-b', iban: 'ES7620770024003102575766', name: 'Hucha' },
      ]),
    ),
  )
  try {
    const { state } = await startConnection(request, cookie, provider)
    const res = await request(`/api/bank-sync/callback?code=code-1&state=${state}`, { headers: { cookie } })
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=connected')

    const [row] = connectionRows(sqlite)
    assert.equal(row!.user_id, userId)
    assert.equal(row!.status, 'active')
    assert.equal(row!.session_id, 'session-1')
    assert.equal(row!.auth_state, null, 'the state is single use')
    assert.equal(row!.valid_until, Date.parse('2027-06-01T10:00:00Z'))

    const links = linkRows(sqlite)
    assert.deepEqual(
      links.map((link) => [link.identification_hash, link.eb_account_uid, link.iban_last4, link.currency, link.product_id]),
      [
        ['hash-a', 'uid-a', '1332', 'EUR', null],
        ['hash-b', 'uid-b', '5766', 'EUR', null],
      ],
    )
    for (const link of links) assert.equal(link.user_id, userId)

    const listed = await request('/api/bank-sync/connections', { headers: { cookie } })
    assert.equal(listed.status, 200)
    const body = (await listed.json()) as unknown[]
    assert.deepEqual(Object.keys(body[0] as object).sort(), ['aspspCountry', 'aspspName', 'id', 'links', 'status', 'validUntil'])
    const text = JSON.stringify(body)
    for (const secret of ['session-1', 'ES9121000418450200051332', 'hash-a', 'uid-a']) {
      assert.ok(!text.includes(secret), `the connection list carries ${secret}`)
    }
  } finally {
    provider.restore()
  }
})

test('the callback rejects an unknown, expired, reused or foreign state without calling the provider (S2, S10)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const ana = await signUp('ana@example.com')
  const bob = await signUp('bob@example.com')
  await connectCredentials(request, ana.cookie)
  await connectCredentials(request, bob.cookie)
  const provider = stubProvider(
    happyProvider(() => sessionOf('session-1', [{ hash: 'hash-a', uid: 'uid-a', iban: 'ES9121000418450200051332', name: 'Ana' }])),
  )
  try {
    const cases: { name: string; cookie: string; state: string; setup?: () => void }[] = []
    const started = await startConnection(request, ana.cookie, provider)
    cases.push({ name: 'unknown state', cookie: ana.cookie, state: crypto.randomUUID() })
    cases.push({
      name: 'expired state',
      cookie: ana.cookie,
      state: started.state,
      setup: () =>
        sqlite.prepare('update bank_connection set created_at = ? where auth_state = ?').run(Date.now() - 16 * 60 * 1000, started.state),
    })
    const other = await startConnection(request, bob.cookie, provider)
    cases.push({ name: 'another user\u2019s state', cookie: ana.cookie, state: other.state })

    for (const { name, cookie, state, setup } of cases) {
      setup?.()
      const before = JSON.stringify({ connections: connectionRows(sqlite), links: linkRows(sqlite) })
      const providerCalls = provider.calls.length
      const res = await request(`/api/bank-sync/callback?code=code-1&state=${state}`, { headers: { cookie } })
      assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=error', name)
      assert.equal(provider.calls.length, providerCalls, `${name}: no provider call`)
      assert.equal(JSON.stringify({ connections: connectionRows(sqlite), links: linkRows(sqlite) }), before, name)
    }

    // A used state never works twice: the first callback consumes it.
    const fresh = await startConnection(request, ana.cookie, provider)
    const first = await request(`/api/bank-sync/callback?code=code-1&state=${fresh.state}`, { headers: { cookie: ana.cookie } })
    assert.equal(redirectPath(first), 'https://app.test/accounts?bankSync=connected')
    const afterSuccess = JSON.stringify({ connections: connectionRows(sqlite), links: linkRows(sqlite) })
    const providerCalls = provider.calls.length
    const reused = await request(`/api/bank-sync/callback?code=code-1&state=${fresh.state}`, { headers: { cookie: ana.cookie } })
    assert.equal(redirectPath(reused), 'https://app.test/accounts?bankSync=error')
    assert.equal(provider.calls.length, providerCalls)
    assert.equal(JSON.stringify({ connections: connectionRows(sqlite), links: linkRows(sqlite) }), afterSuccess)
  } finally {
    provider.restore()
  }
})

test('an authorization that never finished is listed as failed, never as expired nor as waiting (D9)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])))
  try {
    const { state } = await startConnection(request, cookie, provider)
    sqlite.prepare('update bank_connection set created_at = ? where auth_state = ?').run(Date.now() - 16 * 60 * 1000, state)

    const listed = (await (await request('/api/bank-sync/connections', { headers: { cookie } })).json()) as {
      status: string
    }[]
    assert.deepEqual(listed.map((row) => row.status), ['failed'])
  } finally {
    provider.restore()
  }
})

test('a consent that ran out is listed as expired, not as one that never finished (D4)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider(happyProvider(() => sessionOf('session-1', [])))
  try {
    const { state } = await startConnection(request, cookie, provider)
    await request(`/api/bank-sync/callback?code=code-1&state=${state}`, { headers: { cookie } })
    sqlite.prepare('update bank_connection set valid_until = ?').run(Date.now() - 1000)

    const listed = (await (await request('/api/bank-sync/connections', { headers: { cookie } })).json()) as {
      status: string
    }[]
    assert.deepEqual(listed.map((row) => row.status), ['expired'])
  } finally {
    provider.restore()
  }
})

test('a bank that answers the callback with an error leaves the connection incomplete and says so (S4)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider(happyProvider(() => sessionOf('session-1', [])))
  try {
    const { state } = await startConnection(request, cookie, provider)
    const res = await request(`/api/bank-sync/callback?error=ACCESS_DENIED&error_description=The user denied&state=${state}`, {
      headers: { cookie },
    })
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=error')
    assert.ok(!redirectPath(res).includes('ACCESS_DENIED'))
    assert.deepEqual(provider.of('/sessions'), [])
    const [row] = connectionRows(sqlite)
    assert.equal(row!.status, 'failed')
    assert.equal(row!.session_id, null)
  } finally {
    provider.restore()
  }
})

test('a provider failure at the callback is reported as an error, not as a connection', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider((call) =>
    call.path === '/sessions' ? json({ error: 'SESSION_NOT_CREATED', message: 'code expired' }, 400) : happyProvider(() => sessionOf('s', []))(call),
  )
  try {
    const { state } = await startConnection(request, cookie, provider)
    const res = await request(`/api/bank-sync/callback?code=code-1&state=${state}`, { headers: { cookie } })
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=error')
    const [row] = connectionRows(sqlite)
    assert.equal(row!.status, 'failed', 'a session that could not be created is not a finished consent')
    assert.equal(row!.session_id, null)
    assert.deepEqual(linkRows(sqlite), [])
  } finally {
    provider.restore()
  }
})

test('two callbacks with the same state at once exchange the code once and open one consent (S3)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { userId, cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider(async (call) => {
    // A slow answer widens the window a second callback could slip into.
    if (call.path === '/sessions' && call.method === 'POST') await new Promise((resolve) => setTimeout(resolve, 10))
    return happyProvider(() =>
      sessionOf('session-1', [{ hash: 'hash-a', uid: 'uid-a', iban: 'ES9121000418450200051332', name: 'Ana' }]),
    )(call)
  })
  try {
    const { state } = await startConnection(request, cookie, provider)
    const results = await Promise.all([
      request(`/api/bank-sync/callback?code=code-1&state=${state}`, { headers: { cookie } }),
      request(`/api/bank-sync/callback?code=code-1&state=${state}`, { headers: { cookie } }),
    ])
    assert.deepEqual(results.map(redirectPath).sort(), [
      'https://app.test/accounts?bankSync=connected',
      'https://app.test/accounts?bankSync=error',
    ])
    assert.equal(provider.of('/sessions').length, 1, 'one code is exchanged once')
    const connections = connectionRows(sqlite)
    assert.equal(connections.length, 1)
    assert.deepEqual(
      connections.filter((row) => row.status === 'active').map((row) => row.session_id),
      ['session-1'],
    )
    assert.ok(connections.every((row) => row.user_id === userId))
  } finally {
    provider.restore()
  }
})

test('a callback whose stored credential is gone ends in the error redirect, without asking the provider (S2)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  const provider = stubProvider(happyProvider(() => sessionOf('s', [])))
  try {
    const { state } = await startConnection(request, cookie, provider)
    const removed = await request('/api/bank-sync/credentials', { method: 'DELETE', headers: { cookie } })
    assert.equal(removed.status, 200)
    const sent = provider.calls.length

    const res = await request(`/api/bank-sync/callback?code=code-1&state=${state}`, { headers: { cookie } })
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=error')
    // The browser learns the result and nothing else: no error code, no provider text.
    assert.deepEqual([...new URL(res.headers.get('location')!).searchParams.keys()], ['bankSync'])
    assert.equal(provider.calls.length, sent, 'nothing reaches the provider without a readable key')
    const [row] = connectionRows(sqlite)
    assert.equal(row!.status, 'failed')
    assert.equal(row!.auth_state, null)
    assert.equal(row!.session_id, null)
  } finally {
    provider.restore()
  }
})

test('a failed revoke of the replaced session still leaves the new consent active and connected (D9)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { cookie } = await signUp()
  await connectCredentials(request, cookie)
  let sessionId = 'session-1'
  let uid = 'uid-first'
  const provider = stubProvider((call) =>
    call.method === 'DELETE'
      ? json({ error: 'INTERNAL_ERROR', message: 'session store unavailable' }, 500)
      : happyProvider(() => sessionOf(sessionId, [{ hash: 'hash-a', uid, iban: 'ES9121000418450200051332', name: 'Ana' }]))(call),
  )
  try {
    const first = await startConnection(request, cookie, provider)
    const connected = await request(`/api/bank-sync/callback?code=c1&state=${first.state}`, { headers: { cookie } })
    assert.equal(redirectPath(connected), 'https://app.test/accounts?bankSync=connected')

    sessionId = 'session-2'
    uid = 'uid-second'
    const second = await startConnection(request, cookie, provider)
    const res = await request(`/api/bank-sync/callback?code=c2&state=${second.state}`, { headers: { cookie } })
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=connected')

    const connections = connectionRows(sqlite)
    assert.deepEqual(
      connections.filter((row) => row.status === 'active').map((row) => row.session_id),
      ['session-2'],
    )
    assert.equal(connections.find((row) => row.status === 'expired')!.session_id, 'session-1')
    assert.deepEqual(provider.of('/sessions/session-1').map((call) => call.method), ['DELETE'])
    assert.deepEqual(linkRows(sqlite).map((link) => link.eb_account_uid), ['uid-second'])
  } finally {
    provider.restore()
  }
})

test('reconnecting keeps the product mapping, by identification hash (S4)', async () => {
  const { request, sqlite, signUp } = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const { userId, cookie } = await signUp()
  seedProduct(sqlite, userId, 'product-1')
  await connectCredentials(request, cookie)
  let uid = 'uid-first'
  let sessionId = 'session-1'
  const provider = stubProvider(
    happyProvider(() => sessionOf(sessionId, [{ hash: 'hash-a', uid, iban: 'ES9121000418450200051332', name: 'Ana' }])),
  )
  try {
    const first = await startConnection(request, cookie, provider)
    await request(`/api/bank-sync/callback?code=c1&state=${first.state}`, { headers: { cookie } })
    const [link] = linkRows(sqlite)
    const mapped = await request(`/api/bank-sync/links/${link!.id}`, stored(cookie, { productId: 'product-1' }, 'PATCH'))
    assert.equal(mapped.status, 200)

    uid = 'uid-second'
    sessionId = 'session-2'
    const second = await startConnection(request, cookie, provider)
    const res = await request(`/api/bank-sync/callback?code=c2&state=${second.state}`, { headers: { cookie } })
    assert.equal(redirectPath(res), 'https://app.test/accounts?bankSync=connected')

    const links = linkRows(sqlite)
    assert.equal(links.length, 1, 'the same account is one link, not a second one')
    assert.equal(links[0]!.product_id, 'product-1')
    assert.equal(links[0]!.eb_account_uid, 'uid-second')

    const connections = connectionRows(sqlite)
    assert.equal(connections.length, 2)
    const active = connections.filter((row) => row.status === 'active')
    assert.deepEqual(active.map((row) => row.session_id), ['session-2'])
    assert.equal(connections.find((row) => row.status === 'expired')!.session_id, 'session-1')
    assert.deepEqual(provider.of('/sessions/session-1').map((call) => call.method), ['DELETE'])
  } finally {
    provider.restore()
  }
})
