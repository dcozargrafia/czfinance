import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openTestDb } from '../../test/fake-d1.ts'
import { seedCardUser, USER_ID } from '../../test/seed.ts'
import '../../test/ts-imports.ts'

const { createDb } = await import('../../db.ts')
const { listTransactions, listTransactionsInput } = await import('./list-transactions.ts')
const { searchTransactionsInput } = await import('./search-transactions.ts')
const { summarizeTransactions, summarizeTransactionsInput } = await import('./summarize-transactions.ts')

for (const [reason, q] of [
  ['seven meaningful terms', 'alpha bravo charlie delta echo foxtrot golf'],
  ['a UTF-8 LIKE pattern over 50 bytes', '界'.repeat(17)],
  ['a 51-byte LIKE pattern including wildcards', '界'.repeat(16) + 'a'],
]) {
  test(`all transaction search inputs reject ${reason}`, () => {
    for (const schema of [listTransactionsInput, summarizeTransactionsInput, searchTransactionsInput]) {
      const result = schema.safeParse({ q })
      assert.equal(result.success, false)
      assert.deepEqual(result.error?.issues[0]?.path, ['q'])
    }
  })
}

test('list and summary execute a six-term search with a 50-byte pattern and all filters', async (t) => {
  const { sqlite, d1 } = openTestDb()
  t.after(() => sqlite.close())
  seedCardUser(sqlite)
  const db = createDb(d1)
  const q = `expenses at alpha bravo charlie delta echo ${'界'.repeat(16)}`
  const filters = {
    q,
    type: 'expense',
    sourceType: 'product',
    sourceId: 'product-1',
    categoryId: 'category-1',
    counterpartyId: 'counterparty-1',
    from: '2026-10-21',
    to: '2026-10-22',
  }

  assert.deepEqual(await listTransactions(db, USER_ID, 'es', listTransactionsInput.parse({ ...filters, limit: 200 })), [])
  assert.deepEqual(await summarizeTransactions(db, USER_ID, 'es', summarizeTransactionsInput.parse(filters)), [])
})
