import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { openTestDb } from '../../test/fake-d1.ts'
import { seedCardUser, USER_ID } from '../../test/seed.ts'
import '../../test/ts-imports.ts'

const { createDb } = await import('../../db.ts')
const { createTransfer } = await import('./create-transfer.ts')
const { listTransfers } = await import('./list-transfers.ts')

const setup = () => {
  const { sqlite, d1 } = openTestDb()
  seedCardUser(sqlite)
  sqlite.exec(`INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet-1', '${USER_ID}', 'Cash', 'COP', 1)`)
  return createDb(d1)
}

// D1 caps a query at 100 bound parameters: a full page of transfers must not bind one per row.
test('a page of 100 transfers is listed without exceeding the D1 parameter limit', async () => {
  const db = setup()
  for (let i = 0; i < 100; i++) {
    await createTransfer(db, USER_ID, {
      from: { type: 'product', id: 'product-1' },
      to: { type: 'cash_wallet', id: 'wallet-1' },
      amount: 100,
    })
  }

  assert.equal((await listTransfers(db, USER_ID, { limit: 100 })).length, 100)
})

test('transfer types match the unfiltered listing even when the match is older than the page', async () => {
  const { sqlite, d1 } = openTestDb()
  seedCardUser(sqlite)
  sqlite.exec(`
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-2', 'user-1', 'Other bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES
      ('account-2', 'user-1', 'bank-2', 'Checking', 1), ('account-3', 'user-1', 'bank-1', 'Savings', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES
      ('same-bank', 'user-1', 'account-3', 'savings', 'Savings', 'COP', 1),
      ('other-bank', 'user-1', 'account-2', 'checking', 'Checking', 'COP', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES
      ('wallet-1', 'user-1', 'Cash', 'COP', 1), ('wallet-2', 'user-1', 'Other cash', 'COP', 1);
    INSERT INTO transfer (id, user_id, from_product_id, from_cash_wallet_id, to_product_id, to_cash_wallet_id,
      to_card_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, created_at)
    VALUES
      ('same-bank', 'user-1', 'product-1', NULL, 'same-bank', NULL, NULL, 100, 'COP', 100, 'COP', 1, 1),
      ('other-bank', 'user-1', 'product-1', NULL, 'other-bank', NULL, NULL, 100, 'COP', 100, 'COP', 2, 1),
      ('withdrawal', 'user-1', 'product-1', NULL, NULL, 'wallet-1', NULL, 100, 'COP', 100, 'COP', 3, 1),
      ('deposit', 'user-1', NULL, 'wallet-1', 'product-1', NULL, NULL, 100, 'COP', 100, 'COP', 4, 1),
      ('cash-exchange', 'user-1', NULL, 'wallet-1', NULL, 'wallet-2', NULL, 100, 'COP', 100, 'COP', 5, 1),
      ('card-payment', 'user-1', NULL, 'wallet-1', NULL, NULL, 'card-1', 100, 'COP', 100, 'COP', 6, 1);
  `)
  const db = createDb(d1)
  const rows = await listTransfers(db, USER_ID, {})

  assert.equal(rows.length, 6)
  assert.equal(new Set(rows.map((row) => row.type)).size, 6)
  for (const row of rows.toReversed()) {
    assert.deepEqual(await listTransfers(db, USER_ID, { type: row.type, limit: 1 }), [row])
  }
})

test('an empty transfer page does not query linked FX transactions', async () => {
  const { sqlite, d1 } = openTestDb()
  seedCardUser(sqlite)
  const prepare = mock.method(d1, 'prepare')

  assert.deepEqual(await listTransfers(createDb(d1), USER_ID, { type: 'deposit' }), [])
  assert.equal(prepare.mock.callCount(), 1)
})
