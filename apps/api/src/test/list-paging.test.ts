import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from './app.ts';
import { openTestDb } from './fake-d1.ts';
import { seedCardUser, USER_ID } from './seed.ts';

const { createDb } = await import('../db.ts');
const { listTransactionsInput, listTransactionsPage } = await import('../features/transactions/list-transactions.ts');
const { searchTransactions } = await import('../features/transactions/search-transactions.ts');
const { listTransfersInput, listTransfersPage } = await import('../features/transfers/list-transfers.ts');

type Page<Item> = { items: Item[]; nextCursor: string | null };

/** Reads page after page until no cursor comes back. */
async function readAll<Item>(read: (cursor?: string) => Promise<Page<Item>>) {
  const pages: Item[][] = [];
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    pages.push(page.items);
    cursor = page.nextCursor ?? undefined;
    assert.ok(pages.length <= 143, 'the cursor never ends');
  } while (cursor);
  return pages;
}

const DAY = Date.parse('2026-10-02T05:00:00Z');
const OTHER_USER = 'user-2';
const pad = (index: number) => String(index).padStart(3, '0');

/** 143 movements and 143 transfers of Ana, 120 of each on one instant, among rows of another user on that same instant. */
function seedLongLists() {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('${OTHER_USER}', 'Bea', 'bea@example.com', 1, 1, 1);
    INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at) VALUES ('${OTHER_USER}', 'CO', 'en', 'America/Bogota', 'COP', 1);
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-b', '${OTHER_USER}', 'Bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('account-b', '${OTHER_USER}', 'bank-b', 'Checking', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES ('product-b', '${OTHER_USER}', 'account-b', 'checking', 'Card', 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-b', '${OTHER_USER}', 'Food', 'expense', 1);
  `);
  const addMovement = sqlite.prepare(`
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at, created_at)
    VALUES (?, ?, 'expense', 100, 'COP', ?, ?, ?, ?, 1)
  `);
  const addTransfer = sqlite.prepare(`
    INSERT INTO transfer (id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, sent_at, created_at)
    VALUES (?, ?, ?, ?, 100, 'COP', 100, 'COP', ?, 1)
  `);
  for (let index = 0; index < 143; index += 1) {
    const at = index < 120 ? DAY : DAY + (index % 5) * 86_400_000;
    // The ids run against the insertion order, so an order by id would fail the order check below.
    const id = pad(999 - index);
    addMovement.run(`a-${id}`, USER_ID, 'product-1', 'category-1', index % 2 ? 'Coffee shop' : 'Books', at);
    addMovement.run(`b-${id}`, OTHER_USER, 'product-b', 'category-b', 'Coffee shop', at);
    addTransfer.run(`a-${id}`, USER_ID, 'product-1', 'product-1', at);
    addTransfer.run(`b-${id}`, OTHER_USER, 'product-b', 'product-b', at);
  }
  const idsOf = (table: string, where = '1 = 1') =>
    sqlite
      .prepare(
        `SELECT id FROM "${table}" WHERE user_id = '${USER_ID}' AND ${where}
         ORDER BY ${table === 'transfer' ? 'sent_at' : 'occurred_at'} DESC, rowid DESC`,
      )
      .all()
      .map((row) => row.id);
  return { sqlite, db: createDb(d1), idsOf };
}

for (const limit of [1, 10, 100, 143, 200]) {
  test(`movements in pages of ${limit}: every row once, the last saved first within an instant`, async () => {
    const { db, idsOf } = seedLongLists();
    const pages = await readAll((cursor) => listTransactionsPage(db, USER_ID, 'en', { limit, cursor }));

    assert.deepEqual(
      pages.flat().map((row) => row.id),
      idsOf('transaction'),
    );
    assert.equal(pages.length, Math.ceil(143 / limit), 'a full last page promises nothing more');
  });

  test(`transfers in pages of ${limit}: every row once`, async () => {
    const { db, idsOf } = seedLongLists();
    const pages = await readAll((cursor) => listTransfersPage(db, USER_ID, { limit, cursor }));

    assert.deepEqual(
      pages.flat().map((row) => row.id),
      idsOf('transfer'),
    );
    assert.equal(pages.length, Math.ceil(143 / limit));
  });
}

test('pages follow the filters and the search', async () => {
  const { db, idsOf } = seedLongLists();
  const filters = {
    q: 'coffee',
    type: 'expense',
    sourceType: 'product',
    sourceId: 'product-1',
    categoryId: 'category-1',
    from: '2026-10-02',
    to: '2026-10-03',
  } as const;
  const pages = await readAll((cursor) => listTransactionsPage(db, USER_ID, 'en', { ...filters, limit: 7, cursor }));
  const expected = idsOf('transaction', `title = 'Coffee shop' AND occurred_at = ${DAY}`);

  assert.ok(expected.length > 60);
  assert.deepEqual(
    pages.flat().map((row) => row.id),
    expected,
  );

  const transfers = await readAll((cursor) =>
    listTransfersPage(db, USER_ID, { type: 'own_same_bank', limit: 7, cursor }),
  );
  assert.deepEqual(
    transfers.flat().map((row) => row.id),
    idsOf('transfer'),
  );
});

test('an agent reads every match of a search, with its default page', async () => {
  const { db, idsOf } = seedLongLists();
  const pages = await readAll(async (cursor) => {
    const { results, nextCursor } = await searchTransactions(db, USER_ID, 'en', { q: 'coffee', cursor });
    return { items: results, nextCursor };
  });

  assert.equal(pages[0]?.length, 20);
  assert.deepEqual(
    pages.flat().map((line) => line.split(' | ')[5]),
    idsOf('transaction', `title = 'Coffee shop'`),
  );
});

test('rows added on top or deleted, the last one seen included, neither repeat nor skip the rest', async () => {
  const { sqlite, db, idsOf } = seedLongLists();
  const before = idsOf('transaction');
  const first = await listTransactionsPage(db, USER_ID, 'en', { limit: 50 });
  sqlite.prepare('DELETE FROM "transaction" WHERE id = ?').run(first.items.at(-1)!.id);
  sqlite.exec(`
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at, created_at)
    VALUES ('new', '${USER_ID}', 'expense', 100, 'COP', 'product-1', 'category-1', 'New', ${DAY + 30 * 86_400_000}, 1);
  `);
  const second = await listTransactionsPage(db, USER_ID, 'en', { limit: 200, cursor: first.nextCursor! });

  assert.deepEqual(
    second.items.map((row) => row.id),
    before.slice(50),
  );
});

test('a cursor of another user opens none of their rows', async () => {
  const { db } = seedLongLists();
  const { nextCursor } = await listTransactionsPage(db, USER_ID, 'en', { limit: 10 });
  const { items } = await listTransactionsPage(db, OTHER_USER, 'en', { limit: 200, cursor: nextCursor! });

  assert.ok(items.length > 0);
  assert.ok(items.every((row) => row.id.startsWith('b-')));
});

test('a six-term search with every filter and a cursor fits in the D1 parameter limit', async () => {
  const { db } = seedLongLists();
  const input = listTransactionsInput.parse({
    q: 'alpha bravo charlie delta echo foxtrot',
    type: 'expense',
    sourceType: 'product',
    sourceId: 'product-1',
    categoryId: 'category-1',
    from: '2026-10-01',
    to: '2026-10-09',
    limit: 200,
    cursor: `${DAY}_10`,
  });

  assert.deepEqual(await listTransactionsPage(db, USER_ID, 'es', input), { items: [], nextCursor: null });
});

test('a cursor that no page gave is refused', () => {
  for (const cursor of ['', 'abc', '1', '1_', '1_2_3', '1.5_2', `1_2' OR 1=1`]) {
    assert.equal(listTransactionsInput.safeParse({ cursor }).success, false, cursor);
    assert.equal(listTransfersInput.safeParse({ cursor }).success, false, cursor);
  }
});

test('the page routes answer items and a cursor, and the list routes stay arrays', async () => {
  const { request, signUp } = createTestApp();
  const { cookie } = await signUp();
  await request('/api/onboarding', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      country: 'co',
      locale: 'en',
      timezone: 'America/Bogota',
      primaryCurrency: 'COP',
      currencies: [],
    }),
  });
  for (const path of ['/api/transactions', '/api/transfers']) {
    const page = await request(`${path}/page?limit=100`, { headers: { cookie } });
    assert.deepEqual(await page.json(), { items: [], nextCursor: null });
    assert.deepEqual(await (await request(path, { headers: { cookie } })).json(), []);
    assert.equal((await request(`${path}/page?cursor=nope`, { headers: { cookie } })).status, 400);
  }
});
