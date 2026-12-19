import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { listTransactions, listTransactionsInput } = await import('./list-transactions.ts');
const { searchTransactionsInput } = await import('./search-transactions.ts');
const { searchTransactions } = await import('./search-transactions.ts');
const { summarizeTransactions, summarizeTransactionsInput } = await import('./summarize-transactions.ts');

for (const [reason, q] of [
  ['seven meaningful terms', 'alpha bravo charlie delta echo foxtrot golf'],
  ['a UTF-8 LIKE pattern over 50 bytes', '界'.repeat(17)],
  ['a 51-byte LIKE pattern including wildcards', '界'.repeat(16) + 'a'],
]) {
  test(`all transaction search inputs reject ${reason}`, () => {
    for (const schema of [listTransactionsInput, summarizeTransactionsInput, searchTransactionsInput]) {
      const result = schema.safeParse({ q });
      assert.equal(result.success, false);
      assert.deepEqual(result.error?.issues[0]?.path, ['q']);
    }
  });
}

test('list and summary execute a six-term search with a 50-byte pattern and all filters', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  const db = createDb(d1);
  const q = `expenses at alpha bravo charlie delta echo ${'界'.repeat(16)}`;
  const filters = {
    q,
    type: 'expense',
    sourceType: 'product',
    sourceId: 'product-1',
    categoryId: 'category-1',
    counterpartyId: 'counterparty-1',
    from: '2026-10-21',
    to: '2026-10-22',
  };

  assert.deepEqual(
    await listTransactions(db, USER_ID, 'es', listTransactionsInput.parse({ ...filters, limit: 200 })),
    [],
  );
  assert.deepEqual(await summarizeTransactions(db, USER_ID, 'es', summarizeTransactionsInput.parse(filters)), []);
});

test('list and search keep an excluded movement and mark it, while the summary leaves it out', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, excluded, occurred_at, created_at) VALUES
      ('counted', 'user-1', 'expense', 1000, 'COP', 'product-1', 'category-1', 'Counted', 0, ${Date.parse('2026-10-02T15:00:00Z')}, 1),
      ('ignored', 'user-1', 'expense', 5000, 'COP', 'product-1', 'category-1', 'Shop', 1, ${Date.parse('2026-10-02T16:00:00Z')}, 1);
  `);
  const db = createDb(d1);

  const listed = await listTransactions(db, USER_ID, 'en', {});
  assert.deepEqual(
    listed.map((row) => [row.id, row.excluded]),
    [
      ['ignored', true],
      ['counted', false],
    ],
  );
  const found = await searchTransactions(db, USER_ID, 'en', { q: 'Shop' });
  assert.equal(found.length, 1);
  assert.match(found[0]!, / \| excluded$/);
  assert.deepEqual(await summarizeTransactions(db, USER_ID, 'en', summarizeTransactionsInput.parse({})), [
    { type: 'expense', currency: 'COP', amount: 10 },
  ]);
});
