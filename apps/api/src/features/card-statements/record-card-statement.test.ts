import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { openTestDb } from '../../test/fake-d1.ts'
import { seedCardUser, USER_ID } from '../../test/seed.ts'
import '../../test/ts-imports.ts'

const { createDb } = await import('../../db.ts')
const { recordCardStatement } = await import('./record-card-statement.ts')

test('recording a statement reads the owned card only once', async () => {
  const { sqlite, d1 } = openTestDb()
  seedCardUser(sqlite)
  const prepare = mock.method(d1, 'prepare')

  const statement = await recordCardStatement(createDb(d1), USER_ID, {
    cardId: 'card-1', closedOn: '2026-09-30', dueOn: '2026-10-20', payment: 150,
  })

  assert.equal(statement.currency, 'COP')
  assert.equal(statement.payment, 150)
  assert.equal(prepare.mock.calls.filter(({ arguments: [sql] }) => sql.includes('from "card"')).length, 1)
})
