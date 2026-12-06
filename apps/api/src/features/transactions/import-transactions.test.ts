import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openTestDb } from '../../test/fake-d1.ts'
import { seedCardUser, USER_ID } from '../../test/seed.ts'
import '../../test/ts-imports.ts'
import { dayOf, dayWindow, duplicateFlags, instantOfDay, type MovementFingerprint } from './duplicate.ts'

const { createDb } = await import('../../db.ts')
const { importTransactions, importTransactionsInput } = await import('./import-transactions.ts')

const BOGOTA = 'America/Bogota'
const TOKYO = 'Asia/Tokyo'

const row = (over: Partial<MovementFingerprint> = {}): MovementFingerprint => ({
  type: 'expense',
  amountCents: 4500050,
  occurredAt: instantOfDay(BOGOTA, '2026-10-21'),
  title: null,
  description: null,
  ...over,
})

test('a movement dated the 21 lands on the 21 in the timezone of the user', () => {
  const bogota = instantOfDay(BOGOTA, '2026-10-21')
  assert.equal(dayOf(BOGOTA, bogota), '2026-10-21')
  const tokyo = instantOfDay(TOKYO, '2026-10-21')
  assert.equal(dayOf(TOKYO, tokyo), '2026-10-21')
  // The instant is not the UTC midnight, which in Bogotá is the day before.
  assert.notEqual(bogota.toISOString(), '2026-10-21T00:00:00.000Z')
})

test('the window the import reads covers the local days of the batch', () => {
  const window = dayWindow(BOGOTA, [instantOfDay(BOGOTA, '2026-10-21')])
  assert.equal(window.start.toISOString(), '2026-10-21T05:00:00.000Z')
  assert.equal(window.end.toISOString(), '2026-10-22T05:00:00.000Z')

  const two = dayWindow(BOGOTA, [instantOfDay(BOGOTA, '2026-10-20'), instantOfDay(BOGOTA, '2026-10-22')])
  assert.equal(two.start.toISOString(), '2026-10-20T05:00:00.000Z')
  assert.equal(two.end.toISOString(), '2026-10-23T05:00:00.000Z')
})

test('two movements of the same amount and day with different titles are both imported', () => {
  const verdicts = duplicateFlags(
    [row({ title: 'Exito' }), row({ title: 'Carulla' })],
    [],
    BOGOTA,
  )
  assert.deepEqual(
    verdicts.map((verdict) => verdict.duplicate),
    [false, false],
  )
})

test('two rows of the same batch without a title are not dropped in silence', () => {
  const verdicts = duplicateFlags([row(), row()], [], BOGOTA)
  assert.deepEqual(
    verdicts.map((verdict) => verdict.duplicate),
    [false, false],
  )
  // The second one only looks like the first: the preview shows it and the user decides.
  assert.deepEqual(
    verdicts.map((verdict) => verdict.possible),
    [false, true],
  )
})

test('importing the same statement twice creates nothing the second time', () => {
  const statement = [row({ title: 'Exito' }), row({ title: 'Carulla' })]
  const verdicts = duplicateFlags(statement, statement, BOGOTA)
  assert.deepEqual(
    verdicts.map((verdict) => verdict.duplicate),
    [true, true],
  )
})

for (const dryRun of [true, false]) {
  test(`101 distinct categories fit the D1 bind limit in ${dryRun ? 'preview' : 'commit'}`, async (t) => {
    const { sqlite, d1 } = openTestDb()
    t.after(() => sqlite.close())
    seedCardUser(sqlite)
    const insertCategory = sqlite.prepare(
      "INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, ?, 'expense', 1)",
    )
    const rows = Array.from({ length: 101 }, (_, i) => {
      const categoryId = `import-category-${i}`
      insertCategory.run(categoryId, USER_ID, `Category ${i}`)
      return { type: 'expense', amount: 12.34, occurredAt: '2026-10-21', title: `Purchase ${i}`, categoryId }
    })

    const input = importTransactionsInput.parse({ source: { type: 'product', id: 'product-1' }, rows, dryRun })
    const result = await importTransactions(createDb(d1), USER_ID, 'en', input)
    assert.equal(result.created, dryRun ? 0 : 101)
    assert.equal(result.skipped, 0)
    assert.deepEqual(result.rows.map((row) => row.categoryId), rows.map((row) => row.categoryId))
    assert.equal(result.rows[100]?.categoryName, 'Category 100')
    assert.equal(
      sqlite.prepare('SELECT count(*) AS n FROM "transaction" WHERE user_id = ? AND amount_cents = 1234').get(USER_ID)?.n,
      dryRun ? 0 : 101,
    )
  })
}
