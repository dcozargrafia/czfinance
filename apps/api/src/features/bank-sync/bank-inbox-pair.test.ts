import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  seedConsent,
  seedProduct,
  seedSettings,
  seedSyncRow,
  syncRows,
  transactionRows,
  transferRows,
} from '../../test/bank-sync-provider.ts'
import { createTestApp } from '../../test/app.ts'

// S6, D3: two halves of a transfer between the user's own accounts become one transfer, never an
// income and an expense.

type Scenario = Awaited<ReturnType<typeof twoBanks>>

/** Ana with two banks mapped, plus an unmapped account and one in another currency. */
async function twoBanks() {
  const app = createTestApp()
  const ana = await app.signUp()
  seedSettings(app.sqlite, ana.userId)
  seedProduct(app.sqlite, ana.userId, 'product-openbank', 'EUR')
  seedProduct(app.sqlite, ana.userId, 'product-caixabank', 'EUR')
  seedProduct(app.sqlite, ana.userId, 'product-usd', 'USD')
  seedConsent(app.sqlite, ana.userId, { id: 'connection-openbank', aspspName: 'Openbank' }, [
    { hash: 'hash-openbank', uid: 'link-openbank', productId: 'product-openbank' },
  ])
  seedConsent(app.sqlite, ana.userId, { id: 'connection-caixabank', aspspName: 'CaixaBank' }, [
    { hash: 'hash-caixabank', uid: 'link-caixabank', productId: 'product-caixabank' },
    { hash: 'hash-unmapped', uid: 'link-unmapped', productId: null },
    { hash: 'hash-usd', uid: 'link-usd', currency: 'USD', productId: 'product-usd' },
  ])
  return { ...app, userId: ana.userId, cookie: ana.cookie }
}

/** The expense half on Openbank and the income half on CaixaBank, one day later. */
function pairOf(scenario: Scenario) {
  return {
    expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
      linkId: 'link-openbank',
      externalId: 'ref-out',
      amountCents: 20000,
    }),
    incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
      linkId: 'link-caixabank',
      externalId: 'ref-in',
      type: 'income',
      amountCents: 20000,
      bookedOn: '2026-11-21',
    }),
  }
}

const acceptPair = (scenario: Scenario, ids: { expenseRowId: string; incomeRowId: string }, cookie = scenario.cookie) =>
  scenario.request('/api/bank-sync/inbox/accept-pair', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(ids),
  })

test('accept-pair books one transfer between the two accounts and marks both rows accepted (S6, D3)', async () => {
  const scenario = await twoBanks()
  const ids = pairOf(scenario)

  const res = await acceptPair(scenario, ids)
  assert.equal(res.status, 200)
  const { transferId } = (await res.json()) as { transferId: string }

  assert.deepEqual(
    transferRows(scenario.sqlite).map((row) => [
      row.id,
      row.from_product_id,
      row.to_product_id,
      row.sent_amount_cents,
      row.sent_currency,
      row.received_amount_cents,
      row.sent_at,
    ]),
    [[transferId, 'product-openbank', 'product-caixabank', 20000, 'EUR', 20000, Date.parse('2026-11-20T00:00:00Z')]],
  )
  assert.equal(transactionRows(scenario.sqlite).length, 0, 'a transfer is never an income and an expense')
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => [row.external_id, row.status, row.pair_row_id]),
    [
      ['ref-in', 'accepted', ids.expenseRowId],
      ['ref-out', 'accepted', ids.incomeRowId],
    ],
  )

  const again = await acceptPair(scenario, ids)
  assert.equal(again.status, 404)
  assert.equal(((await again.json()) as { code: string }).code, 'bank_sync_row_not_found')
  assert.equal(transferRows(scenario.sqlite).length, 1, 'a second accept books no second transfer')
})

test('two accepts of the same pair racing book one transfer, not two (S6)', async () => {
  const scenario = await twoBanks()
  const ids = pairOf(scenario)
  raceTheTwoAccepts(scenario.d1)

  // Two requests that both read the rows while they still waited, then both tried to book them.
  const [first, second] = await Promise.all([acceptPair(scenario, ids), acceptPair(scenario, ids)])

  assert.equal(transferRows(scenario.sqlite).length, 1, 'exactly one transfer is written for the pair')
  assert.equal(transactionRows(scenario.sqlite).length, 0)
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => [row.external_id, row.status, row.pair_row_id === null]),
    [
      ['ref-in', 'accepted', false],
      ['ref-out', 'accepted', false],
    ],
  )
  // The request that lost the race booked nothing, so it finds nothing left to accept.
  assert.deepEqual([first.status, second.status].sort(), [200, 404])
  const loser = first.status === 404 ? first : second
  assert.equal(((await loser.json()) as { code: string }).code, 'bank_sync_row_not_found')
})

/**
 * Holds each accept-pair write until both racing requests have read their two halves: the interleaving
 * the reviewer described, where neither sees the other's write before building its batch. D1 runs the
 * two batches one after the other; only the order they reach that point in is what a test has to force.
 */
function raceTheTwoAccepts(d1: D1Database) {
  const reads = 4 // each accept reads its expense half and its income half
  const prepared = d1.prepare.bind(d1)
  const batch = d1.batch.bind(d1)
  let seen = 0
  const waiters: (() => void)[] = []
  d1.prepare = ((sql: string) => {
    if (/^select\b[\s\S]*from "bank_sync_row"/.test(sql)) {
      seen += 1
      if (seen === reads) for (const wake of waiters.splice(0)) wake()
    }
    return prepared(sql)
  }) as D1Database['prepare']
  d1.batch = (async (statements: { sql: string }[]) => {
    const books = statements.some((statement) => /insert into "transfer"/.test(statement.sql))
    if (books && seen < reads) await new Promise<void>((wake) => waiters.push(wake))
    return batch(statements as never)
  }) as unknown as D1Database['batch']
}

/** Rejects one pair the suggestion rule does not make, writing nothing. */
async function rejects(
  seed: (scenario: Scenario) => { expenseRowId: string; incomeRowId: string },
  status: number,
  code: string,
  given: 'ids' | 'swap' = 'ids',
) {
  const scenario = await twoBanks()
  const ids = seed(scenario)
  const res = await acceptPair(
    scenario,
    given === 'swap' ? { expenseRowId: ids.incomeRowId, incomeRowId: ids.expenseRowId } : ids,
  )
  assert.equal(res.status, status, code)
  assert.equal(((await res.json()) as { code: string }).code, code)
  assert.equal(transferRows(scenario.sqlite).length, 0)
  assert.equal(transactionRows(scenario.sqlite).length, 0)
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => row.status),
    ['pending', 'pending'],
  )
}

test('accept-pair refuses a pair that is not the suggested shape (S6)', async () => {
  // Two amounts that do not match.
  await rejects(
    (scenario) => ({
      expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
        linkId: 'link-openbank',
        externalId: 'ref-out',
        amountCents: 20000,
      }),
      incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
        linkId: 'link-caixabank',
        externalId: 'ref-in',
        type: 'income',
        amountCents: 20001,
      }),
    }),
    400,
    'bank_pair_not_suggested',
  )

  // Two days apart.
  await rejects(
    (scenario) => ({
      expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
        linkId: 'link-openbank',
        externalId: 'ref-out',
        bookedOn: '2026-11-20',
      }),
      incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
        linkId: 'link-caixabank',
        externalId: 'ref-in',
        type: 'income',
        bookedOn: '2026-11-22',
      }),
    }),
    400,
    'bank_pair_not_suggested',
  )

  // Both halves on the same account: nothing left it for another account.
  await rejects(
    (scenario) => ({
      expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, { linkId: 'link-openbank', externalId: 'ref-out' }),
      incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
        linkId: 'link-openbank',
        externalId: 'ref-in',
        type: 'income',
      }),
    }),
    400,
    'bank_pair_not_suggested',
  )

  // Two movements of the same sign.
  await rejects(
    (scenario) => ({
      expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, { linkId: 'link-openbank', externalId: 'ref-out' }),
      incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
        linkId: 'link-caixabank',
        externalId: 'ref-in',
      }),
    }),
    400,
    'bank_pair_not_suggested',
  )

  // The two halves given the wrong way round.
  await rejects(pairOf, 400, 'bank_pair_not_suggested', 'swap')

  // A cross-currency transfer is never suggested.
  await rejects(
    (scenario) => ({
      expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, { linkId: 'link-openbank', externalId: 'ref-out' }),
      incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
        linkId: 'link-usd',
        externalId: 'ref-in',
        type: 'income',
      }),
    }),
    400,
    'bank_pair_not_suggested',
  )

  // An account nobody mapped to a product has nowhere to book the transfer.
  await rejects(
    (scenario) => ({
      expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, { linkId: 'link-unmapped', externalId: 'ref-out' }),
      incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
        linkId: 'link-caixabank',
        externalId: 'ref-in',
        type: 'income',
      }),
    }),
    400,
    'bank_sync_row_unmapped',
  )
})

test('a pair of another user’s rows is never booked (S10)', async () => {
  const scenario = await twoBanks()
  const ids = pairOf(scenario)
  const bob = await scenario.signUp('bob@example.com')
  seedSettings(scenario.sqlite, bob.userId)

  const res = await acceptPair(scenario, ids, bob.cookie)
  assert.equal(res.status, 404)
  assert.equal(((await res.json()) as { code: string }).code, 'bank_sync_row_not_found')
  assert.equal(transferRows(scenario.sqlite).length, 0)
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => row.status),
    ['pending', 'pending'],
  )
})

test('a product that changed currency after the fetch is refused, never booked in the wrong money (S10)', async () => {
  const scenario = await twoBanks()
  const ids = pairOf(scenario)
  // The user edits the product after its movements were fetched.
  scenario.sqlite.prepare('update product set currency = ? where id = ?').run('USD', 'product-caixabank')

  const res = await acceptPair(scenario, ids)
  assert.equal(res.status, 400)
  assert.equal(((await res.json()) as { code: string }).code, 'bank_product_currency_mismatch')
  assert.deepEqual(transferRows(scenario.sqlite), [])
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => row.status),
    ['pending', 'pending'],
  )
})
