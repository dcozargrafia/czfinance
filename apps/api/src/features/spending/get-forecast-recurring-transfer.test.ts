import assert from 'node:assert/strict'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, mock, test } from 'node:test'
import { openTestDb } from '../../test/fake-d1.ts'
import { seedCardUser, USER_ID } from '../../test/seed.ts'
import '../../test/ts-imports.ts'

const { createDb } = await import('../../db.ts')
const { getForecast } = await import('./get-forecast.ts')

// Mid-October in Bogota: the forecast runs from the 15th to the end of the month.
const pinClock = () => mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T15:00:00Z') })
afterEach(() => mock.timers.reset())

// The 10,000 COP the user holds on the 15th: an income of it, booked on the 2nd.
const seedBalance = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at) VALUES ('income-1', 'user-1', 'income', 1000000, 'COP', 'product-1', 'category-1', ${Date.parse('2026-10-02T12:00:00Z')}, 1);
  `)

const balancesOf = (result: Awaited<ReturnType<typeof getForecast>>) => result.days.map((point) => point.balance)

/** A set-aside product and one to spend from, next to the checking product the seed already has. */
const seedDestinations = (sqlite: DatabaseSync) =>
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES
      ('savings-1', 'user-1', 'account-1', 'savings', 'Savings', 'COP', 1),
      ('spending-1', 'user-1', 'account-1', 'checking', 'Other', 'COP', 1);
  `)

// A monthly pending transfer of 2,000 COP from the checking product, due on the given date.
const seedTransfer = (sqlite: DatabaseSync, toProductId: string, nextDueOn: string) =>
  sqlite.exec(`
    INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('transfer-1', 'user-1', 'Savings', 200000, 'COP', 'product-1', '${toProductId}', 'monthly', '2026-09-20', '${nextDueOn}', 1, 1);
  `)

test('a pending transfer into a set-aside product leaves on its due date and no other day', async () => {
  pinClock()
  const { sqlite, d1 } = openTestDb()
  seedCardUser(sqlite)
  seedBalance(sqlite)
  seedDestinations(sqlite)
  // 2,000 COP leave for savings on the 20th: the money is still the user's, but no longer spendable.
  seedTransfer(sqlite, 'savings-1', '2026-10-20')

  const result = await getForecast(createDb(d1), USER_ID)

  assert.deepEqual(balancesOf(result), [...Array(5).fill(10_000), ...Array(12).fill(8_000)])
})

test('a pending transfer between two products to spend from never moves the line', async () => {
  pinClock()
  const { sqlite, d1 } = openTestDb()
  seedCardUser(sqlite)
  seedBalance(sqlite)
  seedDestinations(sqlite)
  seedTransfer(sqlite, 'spending-1', '2026-10-20')

  const result = await getForecast(createDb(d1), USER_ID)

  assert.deepEqual(balancesOf(result), Array(17).fill(10_000))
})
