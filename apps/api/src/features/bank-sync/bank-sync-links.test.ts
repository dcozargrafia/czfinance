import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import {
  BANK_KEY,
  connectCredentials,
  json,
  movementOf,
  seedConsent,
  seedProduct,
  stubProvider,
  syncRows,
  transactionsPage,
} from '../../test/bank-sync-provider.ts'
import { createTestApp } from '../../test/app.ts'
import '../../test/ts-imports.ts'

const { syncBankAccounts } = await import('./sync-bank-accounts.ts')

// S4/S9: which accounts a sync is allowed to fetch, and what one failure among them costs.

const NOW = new Date('2026-11-30T13:17:00Z')

async function userWith(app: ReturnType<typeof createTestApp>, seed: (userId: string) => void) {
  const { userId, cookie } = await app.signUp()
  seedProduct(app.sqlite, userId, 'product-eur', 'EUR')
  await connectCredentials(app.request, cookie)
  seed(userId)
  return userId
}

test('a failed retirement of the replaced consent never fetches the account twice (T2.1 R3-002)', async () => {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const userId = await userWith(app, (userId) => {
    // A reconnect whose revoke failed leaves two active consents of the same bank, and the account
    // the new consent no longer shares stays on the old one: only the newest consent is live.
    seedConsent(
      app.sqlite,
      userId,
      { id: 'connection-old', createdAt: 1 },
      [{ hash: 'hash-a', uid: 'uid-old', productId: 'product-eur' }],
    )
    seedConsent(
      app.sqlite,
      userId,
      { id: 'connection-new', createdAt: 2 },
      [{ hash: 'hash-b', uid: 'uid-new', productId: 'product-eur' }],
    )
  })
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-new/transactions'
      ? transactionsPage([movementOf()])
      : json({ error: 'UNEXPECTED' }, 418),
  )
  try {
    const result = await syncBankAccounts(app.db, userId, BANK_KEY, NOW)

    assert.equal(result.links, 1)
    assert.deepEqual(provider.paths(), ['GET /accounts/uid-new/transactions'])
    assert.deepEqual(
      syncRows(app.sqlite).map((row) => row.link_id),
      ['uid-new'],
    )
  } finally {
    provider.restore()
  }
})

test('one link that fails at the provider is logged, and the next one still syncs (S9)', async () => {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const userId = await userWith(app, (userId) => {
    seedConsent(
      app.sqlite,
      userId,
      { id: 'connection-1' },
      [
        { hash: 'hash-a', uid: 'uid-broken', productId: 'product-eur' },
        { hash: 'hash-b', uid: 'uid-fine', productId: 'product-eur' },
      ],
    )
  })
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-broken/transactions'
      ? json({ error: 'INTERNAL_ERROR' }, 500)
      : call.path === '/accounts/uid-fine/transactions'
        ? transactionsPage([movementOf()])
        : json({ error: 'UNEXPECTED' }, 418),
  )
  const log = mock.method(console, 'error', () => {})
  try {
    const result = await syncBankAccounts(app.db, userId, BANK_KEY, NOW)
    const events = log.mock.calls.map((call) => JSON.parse(String(call.arguments[0])) as Record<string, unknown>)
    mock.restoreAll()

    assert.equal(result.links, 1, 'only the link that came back counts as synced')
    assert.deepEqual(
      syncRows(app.sqlite).map((row) => row.link_id),
      ['uid-fine'],
    )
    const failed = events.find((event) => event.event === 'bank_sync.link_failed')
    assert.equal(failed?.linkId, 'uid-broken')
    assert.ok(!JSON.stringify(events).includes('uid-fine'), 'a failure event names the link that failed')
  } finally {
    provider.restore()
  }
})

test('an account with no product and an expired consent are never fetched (S4, S7)', async () => {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const userId = await userWith(app, (userId) => {
    seedConsent(
      app.sqlite,
      userId,
      { id: 'connection-1' },
      [{ hash: 'hash-unmapped', uid: 'uid-unmapped', productId: null }],
    )
    seedConsent(
      app.sqlite,
      userId,
      { id: 'connection-2', aspspName: 'Openbank', validUntil: Date.parse('2026-11-01T00:00:00Z') },
      [{ hash: 'hash-b', uid: 'uid-expired', productId: 'product-eur' }],
    )
    seedConsent(
      app.sqlite,
      userId,
      { id: 'connection-3', aspspName: 'CaixaBank', status: 'expired' },
      [{ hash: 'hash-c', uid: 'uid-revoked', productId: 'product-eur' }],
    )
  })
  const provider = stubProvider(() => json({ error: 'UNEXPECTED' }, 418))
  try {
    const result = await syncBankAccounts(app.db, userId, BANK_KEY, NOW)
    assert.deepEqual(result, { links: 0, movements: 0 })
    assert.deepEqual(provider.calls, [])
  } finally {
    provider.restore()
  }
})

test('a provider that never stops paging is cut at the page cap and logged (S9)', async () => {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY })
  const userId = await userWith(app, (userId) => {
    seedConsent(app.sqlite, userId, { id: 'connection-1' }, [
      { hash: 'hash-a', uid: 'uid-a', productId: 'product-eur' },
    ])
  })
  const provider = stubProvider(() => transactionsPage([movementOf()], 'always-more'))
  const log = mock.method(console, 'error', () => {})
  try {
    await syncBankAccounts(app.db, userId, BANK_KEY, NOW)
    const events = log.mock.calls.map((call) => JSON.parse(String(call.arguments[0])) as Record<string, unknown>)
    mock.restoreAll()

    assert.equal(provider.of('/accounts/uid-a/transactions').length, 20, 'the cap bounds one link')
    assert.equal(syncRows(app.sqlite).length, 1, 'the same movement on every page is one row')
    assert.ok(events.some((event) => event.event === 'bank_sync.page_cap'))
  } finally {
    provider.restore()
  }
})
