import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { seedConsent, seedProduct, seedSettings, seedSyncRow } from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

// Bank inbox categories (#44): the inbox proposes the category the user
// gave earlier movements of the same counterparty.

type InboxRow = { id: string; suggestedCategoryId: string | null };
type Inbox = { groups: { rows: InboxRow[] }[] };

function seedCategory(sqlite: DatabaseSync, userId: string, id: string, kind: 'income' | 'expense' = 'expense') {
  sqlite
    .prepare(`INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, ?, ?, 1)`)
    .run(id, userId, id, kind);
}

/** A bank movement the user accepted earlier, booked under `categoryId`. */
function seedAccepted(
  sqlite: DatabaseSync,
  userId: string,
  linkId: string,
  movement: {
    categoryId: string;
    description: string | null;
    title?: string;
    type?: 'income' | 'expense';
    bookedOn?: string;
  },
) {
  const transactionId = crypto.randomUUID();
  const type = movement.type ?? 'expense';
  const title = movement.title ?? 'COMPRA TARJ 1234';
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, statement_title, description, external_id, occurred_at) VALUES (?, ?, ?, 1000, 'EUR', 'product-eur', ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      transactionId,
      userId,
      type,
      movement.categoryId,
      title,
      title,
      movement.description,
      `ref-${transactionId}`,
      Date.parse('2026-11-01T12:00:00Z'),
    );
  seedSyncRow(sqlite, userId, {
    linkId,
    externalId: `ref-${transactionId}`,
    type,
    bookedOn: movement.bookedOn ?? '2026-11-01',
    title,
    description: movement.description,
    status: 'accepted',
    transactionId,
  });
  return transactionId;
}

/** Ana with one mapped EUR account and her Groceries and Eating out categories. */
async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur', 'EUR');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-1', aspspName: 'Openbank' }, [
    { hash: 'hash-main', uid: 'link-main', productId: 'product-eur' },
  ]);
  seedCategory(app.sqlite, ana.userId, 'groceries');
  seedCategory(app.sqlite, ana.userId, 'eating-out');
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

async function inboxRows(request: ReturnType<typeof createTestApp>['request'], cookie: string) {
  const res = await request('/api/bank-sync/inbox', { headers: { cookie } });
  assert.equal(res.status, 200);
  const inbox = (await res.json()) as Inbox;
  return new Map(inbox.groups.flatMap((group) => group.rows).map((row) => [row.id, row.suggestedCategoryId]));
}

test('a pending row gets the category of earlier accepted movements of the same counterparty (S3, S5)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedAccepted(sqlite, userId, 'link-main', { categoryId: 'groceries', description: 'Mercadona S.A.' });
  const known = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-new',
    description: 'MERCADONA s.a.',
  });
  const unknown = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-ikea', description: 'Ikea' });

  const rows = await inboxRows(request, cookie);
  assert.equal(rows.get(known), 'groceries');
  assert.equal(rows.get(unknown), null, 'a new counterparty gets no suggestion (S9)');
});

test('a movement that never came from the bank teaches the inbox too (#175)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at) VALUES ('mine', ?, 'expense', 900, 'EUR', 'product-eur', 'eating-out', 'Bar Pepe', 1)`,
    )
    .run(userId);
  const pending = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-new',
    title: 'BAR PEPE 1211',
    description: null,
  });

  assert.equal((await inboxRows(request, cookie)).get(pending), 'eating-out');
});

test('the suggestion follows the category the movement carries today, after a recategorization (S3)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const movement = seedAccepted(sqlite, userId, 'link-main', { categoryId: 'groceries', description: 'Bar Pepe' });
  sqlite.prepare(`UPDATE "transaction" SET category_id = 'eating-out' WHERE id = ?`).run(movement);
  const pending = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-new', description: 'Bar Pepe' });

  assert.equal((await inboxRows(request, cookie)).get(pending), 'eating-out');
});

test('another user’s history never suggests a category (ownership)', async () => {
  const { request, cookie, sqlite, signUp, userId } = await user();
  const bea = await signUp('bea@example.com', 'password1234', 'Bea');
  seedProduct(sqlite, bea.userId, 'product-bea', 'EUR');
  seedConsent(sqlite, bea.userId, { id: 'connection-bea', aspspName: 'Openbank' }, [
    { hash: 'hash-bea', uid: 'link-bea', productId: 'product-bea' },
  ]);
  seedCategory(sqlite, bea.userId, 'bea-groceries');
  seedAccepted(sqlite, bea.userId, 'link-bea', { categoryId: 'bea-groceries', description: 'Mercadona S.A.' });
  const pending = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-new',
    description: 'Mercadona S.A.',
  });

  assert.equal((await inboxRows(request, cookie)).get(pending), null);
});

test('a row the inbox pairs into a transfer gets no category (S7)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedConsent(sqlite, userId, { id: 'connection-2', aspspName: 'CaixaBank' }, [
    { hash: 'hash-savings', uid: 'link-savings', productId: 'product-eur' },
  ]);
  seedAccepted(sqlite, userId, 'link-main', { categoryId: 'groceries', description: 'Ana' });
  const leaving = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-out',
    amountCents: 20000,
    description: 'Ana',
  });
  const arriving = seedSyncRow(sqlite, userId, {
    linkId: 'link-savings',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 20000,
    description: 'Ana',
  });

  const rows = await inboxRows(request, cookie);
  assert.equal(rows.get(leaving), null);
  assert.equal(rows.get(arriving), null);
});

async function accept(
  request: ReturnType<typeof createTestApp>['request'],
  cookie: string,
  body: { rowIds: string[]; categoryIds?: Record<string, string> },
) {
  return request('/api/bank-sync/inbox/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

/** Each booked movement's bank id and category, in bank id order. */
const bookedCategories = (sqlite: DatabaseSync) =>
  (
    sqlite
      .prepare(
        `select t.external_id, coalesce(c.system_key, c.id) as category from "transaction" t join category c on c.id = t.category_id where t.external_id is not null order by t.external_id`,
      )
      .all() as { external_id: string; category: string }[]
  ).map((row) => [row.external_id, row.category]);

test('accepting books each row in the category chosen for it, and the rest in "Other" (S1, S9)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedCategory(sqlite, userId, 'salary', 'income');
  const groceries = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a' });
  const salary = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-b',
    type: 'income',
    amountCents: 9000,
  });
  const unchosen = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-c', amountCents: 300 });

  const res = await accept(request, cookie, {
    rowIds: [groceries, salary, unchosen],
    categoryIds: { [groceries]: 'groceries', [salary]: 'salary' },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { accepted: 3, settledIncomes: [], skipped: [] });
  assert.deepEqual(bookedCategories(sqlite), [
    ['ref-a', 'groceries'],
    ['ref-b', 'salary'],
    ['ref-c', 'other_expense'],
  ]);
});

test('another user’s category is refused exactly like one that does not exist, and books nothing (ownership)', async () => {
  const { request, cookie, sqlite, userId, signUp } = await user();
  const bea = await signUp('bea@example.com', 'password1234', 'Bea');
  seedCategory(sqlite, bea.userId, 'bea-groceries');
  const row = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a' });

  const foreign = await accept(request, cookie, { rowIds: [row], categoryIds: { [row]: 'bea-groceries' } });
  const missing = await accept(request, cookie, { rowIds: [row], categoryIds: { [row]: 'no-such-category' } });
  assert.equal(foreign.status, 404);
  assert.equal(missing.status, 404);
  assert.deepEqual(await foreign.json(), await missing.json());
  assert.equal(bookedCategories(sqlite).length, 0);
  assert.equal(
    (sqlite.prepare(`select status from bank_sync_row where id = ?`).get(row) as { status: string }).status,
    'pending',
  );
});

test('a category of the other kind is refused before anything is booked (S5)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedProduct(sqlite, userId, 'product-second', 'EUR');
  seedConsent(sqlite, userId, { id: 'connection-2', aspspName: 'CaixaBank' }, [
    { hash: 'hash-second', uid: 'link-second', productId: 'product-second' },
  ]);
  const fine = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a' });
  // On another account, so the first account's import would already have run if the check came late.
  const income = seedSyncRow(sqlite, userId, { linkId: 'link-second', externalId: 'ref-b', type: 'income' });

  const res = await accept(request, cookie, {
    rowIds: [fine, income],
    categoryIds: { [fine]: 'groceries', [income]: 'groceries' },
  });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { code: string }).code, 'category_kind_mismatch');
  assert.equal(bookedCategories(sqlite).length, 0);
});

test('a row already recorded stays a duplicate whatever category it was given (S6)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at) VALUES ('mine', ?, 'expense', 4550, 'EUR', 'product-eur', 'groceries', 'Compra', ?)`,
    )
    .run(userId, Date.parse('2026-11-20T12:00:00Z'));
  const row = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-same', title: 'Compra' });

  const res = await accept(request, cookie, { rowIds: [row], categoryIds: { [row]: 'eating-out' } });
  assert.deepEqual(await res.json(), { accepted: 0, settledIncomes: [], skipped: [{ id: row, reason: 'duplicate' }] });
});

test('a whole inbox can be accepted at once with a category per row, past D1’s 100 bound parameters (S1)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const rowIds = Array.from({ length: 120 }, (_, index) =>
    seedSyncRow(sqlite, userId, {
      linkId: 'link-main',
      externalId: `ref-${String(index).padStart(3, '0')}`,
      amountCents: 1000 + index,
      title: `Movimiento ${index}`,
    }),
  );
  const categoryIds = Object.fromEntries(rowIds.map((id, index) => [id, index % 2 ? 'groceries' : 'eating-out']));

  const res = await accept(request, cookie, { rowIds, categoryIds });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { accepted: 120, settledIncomes: [], skipped: [] });
  const booked = bookedCategories(sqlite);
  assert.equal(booked.length, 120);
  assert.deepEqual(booked[0], ['ref-000', 'eating-out']);
  assert.deepEqual(booked[119], ['ref-119', 'groceries']);
});

test('more distinct categories than one statement checks are all found, and each row booked in its own (S1)', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const rowIds = Array.from({ length: 105 }, (_, index) => {
    seedCategory(sqlite, userId, `category-${String(index).padStart(3, '0')}`);
    return seedSyncRow(sqlite, userId, {
      linkId: 'link-main',
      externalId: `ref-${String(index).padStart(3, '0')}`,
      amountCents: 1000 + index,
      title: `Movimiento ${index}`,
    });
  });
  const categoryIds = Object.fromEntries(rowIds.map((id, index) => [id, `category-${String(index).padStart(3, '0')}`]));

  const res = await accept(request, cookie, { rowIds, categoryIds });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { accepted: 105, settledIncomes: [], skipped: [] });
  const booked = bookedCategories(sqlite);
  assert.equal(booked.length, 105);
  assert.deepEqual(booked[104], ['ref-104', 'category-104'], 'a category past the first statement');
});

test('a category given for a row outside the request, not pending, or another user’s causes no side effect (ownership)', async () => {
  const { request, cookie, sqlite, userId, signUp } = await user();
  const bea = await signUp('bea@example.com', 'password1234', 'Bea');
  seedProduct(sqlite, bea.userId, 'product-bea', 'EUR');
  seedConsent(sqlite, bea.userId, { id: 'connection-bea', aspspName: 'Openbank' }, [
    { hash: 'hash-bea', uid: 'link-bea', productId: 'product-bea' },
  ]);
  seedCategory(sqlite, bea.userId, 'bea-groceries');
  const booked = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a' });
  const leftOut = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-b' });
  const dismissed = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-c', status: 'dismissed' });
  const beaRow = seedSyncRow(sqlite, bea.userId, { linkId: 'link-bea', externalId: 'ref-bea' });

  const res = await accept(request, cookie, {
    rowIds: [booked],
    categoryIds: { [booked]: 'groceries', [leftOut]: 'groceries', [dismissed]: 'groceries', [beaRow]: 'bea-groceries' },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { accepted: 1, settledIncomes: [], skipped: [] });
  assert.deepEqual(bookedCategories(sqlite), [['ref-a', 'groceries']]);
  const statuses = new Map(
    (sqlite.prepare(`select id, status from bank_sync_row`).all() as { id: string; status: string }[]).map((row) => [
      row.id,
      row.status,
    ]),
  );
  assert.equal(statuses.get(leftOut), 'pending');
  assert.equal(statuses.get(dismissed), 'dismissed');
  assert.equal(statuses.get(beaRow), 'pending');
});
