import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { seedConsent, seedProduct, seedSettings, seedSyncRow } from '../../test/bank-sync-provider.ts'
import { createTestApp } from '../../test/app.ts'

// Bank inbox categories (odd/tasks/bank-inbox-categories.md): the inbox proposes the category the user
// gave earlier movements of the same counterparty.

type InboxRow = { id: string; suggestedCategoryId: string | null }
type Inbox = { groups: { rows: InboxRow[] }[] }

function seedCategory(sqlite: DatabaseSync, userId: string, id: string, kind: 'income' | 'expense' = 'expense') {
  sqlite
    .prepare(`INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, ?, ?, 1)`)
    .run(id, userId, id, kind)
}

/** A bank movement the user accepted earlier, booked under `categoryId`. */
function seedAccepted(
  sqlite: DatabaseSync,
  userId: string,
  linkId: string,
  movement: { categoryId: string; description: string | null; title?: string; type?: 'income' | 'expense'; bookedOn?: string },
) {
  const transactionId = crypto.randomUUID()
  const type = movement.type ?? 'expense'
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at) VALUES (?, ?, ?, 1000, 'EUR', 'product-eur', ?, ?, ?)`,
    )
    .run(transactionId, userId, type, movement.categoryId, movement.title ?? null, Date.parse('2026-11-01T12:00:00Z'))
  seedSyncRow(sqlite, userId, {
    linkId,
    externalId: `ref-${transactionId}`,
    type,
    bookedOn: movement.bookedOn ?? '2026-11-01',
    title: movement.title ?? 'COMPRA TARJ 1234',
    description: movement.description,
    status: 'accepted',
    transactionId,
  })
  return transactionId
}

/** Ana with one mapped EUR account and her Groceries and Eating out categories. */
async function user() {
  const app = createTestApp()
  const ana = await app.signUp()
  seedSettings(app.sqlite, ana.userId)
  seedProduct(app.sqlite, ana.userId, 'product-eur', 'EUR')
  seedConsent(app.sqlite, ana.userId, { id: 'connection-1', aspspName: 'Openbank' }, [
    { hash: 'hash-main', uid: 'link-main', productId: 'product-eur' },
  ])
  seedCategory(app.sqlite, ana.userId, 'groceries')
  seedCategory(app.sqlite, ana.userId, 'eating-out')
  return { ...app, userId: ana.userId, cookie: ana.cookie }
}

async function inboxRows(request: ReturnType<typeof createTestApp>['request'], cookie: string) {
  const res = await request('/api/bank-sync/inbox', { headers: { cookie } })
  assert.equal(res.status, 200)
  const inbox = (await res.json()) as Inbox
  return new Map(inbox.groups.flatMap((group) => group.rows).map((row) => [row.id, row.suggestedCategoryId]))
}

test('a pending row gets the category of earlier accepted movements of the same counterparty (S3, S5)', async () => {
  const { request, cookie, sqlite, userId } = await user()
  seedAccepted(sqlite, userId, 'link-main', { categoryId: 'groceries', description: 'Mercadona S.A.' })
  const known = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-new', description: 'MERCADONA s.a.' })
  const unknown = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-ikea', description: 'Ikea' })

  const rows = await inboxRows(request, cookie)
  assert.equal(rows.get(known), 'groceries')
  assert.equal(rows.get(unknown), null, 'a new counterparty gets no suggestion (S9)')
})

test('the suggestion follows the category the movement carries today, after a recategorization (S3)', async () => {
  const { request, cookie, sqlite, userId } = await user()
  const movement = seedAccepted(sqlite, userId, 'link-main', { categoryId: 'groceries', description: 'Bar Pepe' })
  sqlite.prepare(`UPDATE "transaction" SET category_id = 'eating-out' WHERE id = ?`).run(movement)
  const pending = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-new', description: 'Bar Pepe' })

  assert.equal((await inboxRows(request, cookie)).get(pending), 'eating-out')
})

test('another user’s history never suggests a category (ownership)', async () => {
  const { request, cookie, sqlite, signUp, userId } = await user()
  const bea = await signUp('bea@example.com', 'password123', 'Bea')
  seedProduct(sqlite, bea.userId, 'product-bea', 'EUR')
  seedConsent(sqlite, bea.userId, { id: 'connection-bea', aspspName: 'Openbank' }, [
    { hash: 'hash-bea', uid: 'link-bea', productId: 'product-bea' },
  ])
  seedCategory(sqlite, bea.userId, 'bea-groceries')
  seedAccepted(sqlite, bea.userId, 'link-bea', { categoryId: 'bea-groceries', description: 'Mercadona S.A.' })
  const pending = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-new', description: 'Mercadona S.A.' })

  assert.equal((await inboxRows(request, cookie)).get(pending), null)
})

test('a row the inbox pairs into a transfer gets no category (S7)', async () => {
  const { request, cookie, sqlite, userId } = await user()
  seedConsent(sqlite, userId, { id: 'connection-2', aspspName: 'CaixaBank' }, [
    { hash: 'hash-savings', uid: 'link-savings', productId: 'product-eur' },
  ])
  seedAccepted(sqlite, userId, 'link-main', { categoryId: 'groceries', description: 'Ana' })
  const leaving = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-out', amountCents: 20000, description: 'Ana' })
  const arriving = seedSyncRow(sqlite, userId, {
    linkId: 'link-savings',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 20000,
    description: 'Ana',
  })

  const rows = await inboxRows(request, cookie)
  assert.equal(rows.get(leaving), null)
  assert.equal(rows.get(arriving), null)
})
