import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getTableColumns, getTableName, isTable } from 'drizzle-orm'
import '../../test/ts-imports.ts'

const { guestOwnedTables } = await import('./guest-owned-tables.ts')

const featuresDir = join(fileURLToPath(import.meta.url), '..', '..')

/** The tables of the domain that carry a `user_id`: what a guest owns and must keep. */
async function ownedTableNames(): Promise<string[]> {
  const files = readdirSync(featuresDir, { recursive: true, encoding: 'utf8' }).filter((file) =>
    file.endsWith('.schema.ts'),
  )
  const names: string[] = []
  for (const file of files) {
    // Better Auth owns its own tables: a session goes with its user through its own cascade.
    if (file.replace(/\\/g, '/').startsWith('auth/')) continue
    const module = await import(pathToFileURL(join(featuresDir, file)).href)
    for (const value of Object.values(module)) {
      if (!isTable(value)) continue
      const columns = Object.values(getTableColumns(value))
      if (!columns.some((column) => column.name === 'user_id')) continue
      names.push(getTableName(value))
    }
  }
  return names.sort()
}

test('the guest cleanup names every table with a user_id', async () => {
  const listed = guestOwnedTables.map((table) => getTableName(table)).sort()
  assert.deepEqual(listed, await ownedTableNames())
})
