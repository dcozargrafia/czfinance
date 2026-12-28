import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { seedProduct, seedSettings } from '../../test/bank-sync-provider.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { setTransactionsCategory } = await import('./set-transactions-category.ts');

// Many movements to another category at once (#175).

async function setup(t: TestContext) {
  const app = createTestApp();
  t.after(() => app.sqlite.close());
  const ana = await app.signUp();
  const bob = await app.signUp('bob@example.com');
  for (const [who, id] of [
    [ana, 'ana'],
    [bob, 'bob'],
  ] as const) {
    seedSettings(app.sqlite, who.userId);
    seedProduct(app.sqlite, who.userId, `product-${id}`, 'EUR');
    for (const [category, kind] of [
      ['old', 'expense'],
      ['food', 'expense'],
      ['wage', 'income'],
      ['bonus', 'income'],
    ] as const)
      app.sqlite
        .prepare('INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, ?, ?, 1)')
        .run(`${id}-${category}`, who.userId, category, kind);
  }
  const insert = (
    id: string,
    over: { owner?: 'ana' | 'bob'; type?: 'income' | 'expense'; transferId?: string; excluded?: boolean } = {},
  ) => {
    const owner = over.owner ?? 'ana';
    const type = over.type ?? 'expense';
    app.sqlite
      .prepare(
        `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, transfer_id, excluded, occurred_at, created_at)
         VALUES (?, ?, ?, 100, 'EUR', ?, ?, ?, ?, 1, 1)`,
      )
      .run(
        id,
        owner === 'ana' ? ana.userId : bob.userId,
        type,
        `product-${owner}`,
        `${owner}-${type === 'income' ? 'wage' : 'old'}`,
        over.transferId ?? null,
        over.excluded ? 1 : 0,
      );
  };
  const post = (body: unknown) =>
    app.request('/api/transactions/category', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: ana.cookie },
      body: JSON.stringify(body),
    });
  const categoryOf = (id: string) =>
    (app.sqlite.prepare('SELECT category_id FROM "transaction" WHERE id = ?').get(id) as { category_id: string })
      .category_id;
  return { ...app, ana, insert, post, categoryOf };
}

test('own movements change across D1 chunks; those of a transfer, foreign and unknown ones do not', async (t) => {
  const { sqlite, ana, insert, post, categoryOf } = await setup(t);
  const own = Array.from({ length: 150 }, (_, index) => `own-${index}`);
  for (const id of own) insert(id);
  sqlite
    .prepare(
      `INSERT INTO transfer (id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, created_at)
       VALUES ('transfer-1', ?, 'product-ana', 'product-ana', 100, 'EUR', 100, 'EUR', 1, 1)`,
    )
    .run(ana.userId);
  insert('fee', { transferId: 'transfer-1' });
  insert('foreign', { owner: 'bob' });

  const res = await post({ ids: [...own, 'fee', 'foreign', 'unknown'], expense: 'ana-food' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { updated: 150 });
  assert.ok(own.every((id) => categoryOf(id) === 'ana-food'));
  assert.equal(categoryOf('fee'), 'ana-old');
  assert.equal(categoryOf('foreign'), 'bob-old');
});

test('a mixed selection takes one category per kind, and a kind left out keeps its own', async (t) => {
  const { insert, post, categoryOf } = await setup(t);
  insert('spent');
  insert('earned', { type: 'income' });

  assert.deepEqual(await (await post({ ids: ['spent', 'earned'], expense: 'ana-food' })).json(), { updated: 1 });
  assert.deepEqual([categoryOf('spent'), categoryOf('earned')], ['ana-food', 'ana-wage']);

  await post({ ids: ['spent', 'earned'], expense: 'ana-old', income: 'ana-bonus' });
  assert.deepEqual([categoryOf('spent'), categoryOf('earned')], ['ana-old', 'ana-bonus']);
});

test('a category of the other kind, of another user or that does not exist changes nothing', async (t) => {
  const { insert, post, categoryOf } = await setup(t);
  insert('spent');
  insert('earned', { type: 'income' });
  const ids = ['spent', 'earned'];

  const mismatch = await post({ ids, expense: 'ana-food', income: 'ana-food' });
  assert.equal(mismatch.status, 400);
  assert.equal(((await mismatch.json()) as { code: string }).code, 'category_kind_mismatch');
  assert.equal((await post({ ids, expense: 'bob-food' })).status, 404);
  assert.equal((await post({ ids, expense: 'nope' })).status, 404);
  assert.deepEqual([categoryOf('spent'), categoryOf('earned')], ['ana-old', 'ana-wage']);
});

test('no category, no id or more than 200 ids is refused', async (t) => {
  const { post } = await setup(t);
  assert.equal((await post({ ids: ['spent'] })).status, 400);
  assert.equal((await post({ ids: [], expense: 'ana-food' })).status, 400);
  const ids = Array.from({ length: 201 }, (_, index) => `id-${index}`);
  assert.equal((await post({ ids, expense: 'ana-food' })).status, 400);
});

test('the budgets are checked once per batch, and only for expenses that count', async (t) => {
  const { d1, ana, insert } = await setup(t);
  const db = createDb(d1);
  const checked: string[][] = [];
  const effects = { notify: () => {}, checkBudgets: (ids: string[]) => void checked.push(ids) };
  insert('one');
  insert('two');
  insert('hidden', { excluded: true });
  insert('earned', { type: 'income' });

  await setTransactionsCategory(db, ana.userId, { ids: ['one', 'two', 'hidden'], expense: 'ana-food' }, effects);
  assert.deepEqual(checked, [['ana-food']]);
  await setTransactionsCategory(db, ana.userId, { ids: ['hidden'], expense: 'ana-old' }, effects);
  await setTransactionsCategory(db, ana.userId, { ids: ['earned'], income: 'ana-bonus' }, effects);
  assert.equal(checked.length, 1);
});
