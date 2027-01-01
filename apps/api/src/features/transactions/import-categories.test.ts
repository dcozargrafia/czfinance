import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { seedProduct, seedSettings } from '../../test/bank-sync-provider.ts';

// Categories in the import preview (#175): the dry run proposes the category the user gave earlier
// movements of the same counterparty, whatever their origin, and the import books what the row says.

function seedCategory(sqlite: DatabaseSync, userId: string, id: string, kind: 'income' | 'expense' = 'expense') {
  sqlite
    .prepare(`INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, ?, ?, 1)`)
    .run(id, userId, id, kind);
}

async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur', 'EUR');
  seedCategory(app.sqlite, ana.userId, 'food');
  seedCategory(app.sqlite, ana.userId, 'salary', 'income');
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

/** A movement recorded by hand: no statement text, no bank id. */
const seedByHand = (sqlite: DatabaseSync, userId: string, title: string, categoryId: string, type = 'expense') =>
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at) VALUES (?, ?, ?, 1000, 'EUR', 'product-eur', ?, ?, 1)`,
    )
    .run(crypto.randomUUID(), userId, type, categoryId, title);

async function importRows(
  request: ReturnType<typeof createTestApp>['request'],
  cookie: string,
  rows: Record<string, unknown>[],
  dryRun: boolean,
) {
  const res = await request('/api/transactions/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ source: { type: 'product', id: 'product-eur' }, rows, dryRun }),
  });
  assert.equal(res.status, 200);
  return ((await res.json()) as { rows: { suggestedCategoryId: string | null; categoryName: string }[] }).rows;
}

const aRow = (over: Record<string, unknown> = {}) => ({
  type: 'expense',
  amount: 12.5,
  occurredAt: '2026-11-20',
  title: 'MERCADONA 802518',
  ...over,
});

test('the preview proposes the category learned from an earlier import or a movement recorded by hand', async () => {
  const { request, cookie, sqlite, userId } = await user();
  await importRows(request, cookie, [aRow({ categoryId: 'food' })], false);
  seedByHand(sqlite, userId, 'Nómina', 'salary', 'income');

  const preview = await importRows(
    request,
    cookie,
    [
      aRow({ occurredAt: '2026-11-27', title: 'MERCADONA 114477' }),
      aRow({ type: 'income', title: 'NOMINA' }),
      aRow({ type: 'income', title: 'MERCADONA 114477' }),
      aRow({ title: 'IKEA' }),
    ],
    true,
  );
  assert.deepEqual(
    preview.map((row) => row.suggestedCategoryId),
    ['food', 'salary', null, null],
  );
  assert.equal(preview[0]!.categoryName, 'Other expenses', 'a proposal, never applied on its own');
});

test('a system category teaches nothing, however often it was booked', async () => {
  const { request, cookie, sqlite, userId } = await user();
  await importRows(request, cookie, [aRow(), aRow({ amount: 3 }), aRow({ amount: 4 })], false);
  const next = [aRow({ occurredAt: '2026-11-27' })];
  assert.equal((await importRows(request, cookie, next, true))[0]!.suggestedCategoryId, null);

  seedByHand(sqlite, userId, 'Mercadona', 'food');
  assert.equal((await importRows(request, cookie, next, true))[0]!.suggestedCategoryId, 'food');
});

test('a row that names its category, and a real import, get no proposal', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedByHand(sqlite, userId, 'Mercadona', 'food');
  assert.equal((await importRows(request, cookie, [aRow({ categoryId: 'food' })], true))[0]!.suggestedCategoryId, null);
  assert.equal((await importRows(request, cookie, [aRow()], false))[0]!.suggestedCategoryId, null);
});

test('another user’s history proposes nothing (ownership)', async () => {
  const { request, cookie, sqlite, signUp } = await user();
  const bea = await signUp('bea@example.com', 'password1234', 'Bea');
  seedCategory(sqlite, bea.userId, 'bea-food');
  seedByHand(sqlite, bea.userId, 'Mercadona', 'bea-food');
  assert.equal((await importRows(request, cookie, [aRow()], true))[0]!.suggestedCategoryId, null);
});
