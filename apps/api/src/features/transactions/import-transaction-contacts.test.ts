import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';

// The import takes a contact per row (issue #79): the chosen one is booked, another user's is
// refused, and the preview proposes the contact learned for that counterparty.

function seedCategory(sqlite: DatabaseSync, userId: string, id: string) {
  sqlite
    .prepare(`INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, 'Food', 'expense', 1)`)
    .run(id, userId);
}

function seedContact(sqlite: DatabaseSync, userId: string, id: string, name = id) {
  sqlite
    .prepare(`INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES (?, ?, ?, 'business', 1)`)
    .run(id, userId, name);
}

function seedProduct(sqlite: DatabaseSync, userId: string, id: string) {
  sqlite.prepare(`INSERT INTO bank (id, user_id, name, created_at) VALUES (?, ?, 'Bank', 1)`).run(`bank-${id}`, userId);
  sqlite
    .prepare(`INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES (?, ?, ?, 'Checking', 1)`)
    .run(`account-${id}`, userId, `bank-${id}`);
  sqlite
    .prepare(
      `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES (?, ?, ?, 'savings', 'Hucha', 'EUR', 1)`,
    )
    .run(id, userId, `account-${id}`);
}

function seedSettings(sqlite: DatabaseSync, userId: string) {
  sqlite
    .prepare(
      `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at) VALUES (?, 'ES', 'en', 'UTC', 'EUR', 1)`,
    )
    .run(userId);
  sqlite.prepare(`INSERT INTO user_currency (user_id, code, created_at) VALUES (?, 'EUR', 1)`).run(userId);
}

/** A movement the user recorded earlier, with the text its counterparty came with. */
function seedMovement(
  sqlite: DatabaseSync,
  userId: string,
  movement: { counterpartyId: string; description: string; type?: 'income' | 'expense' },
) {
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, counterparty_id, title, description, occurred_at) VALUES (?, ?, ?, 1000, 'EUR', 'product-eur', 'groceries', ?, 'COMPRA TARJ 1234', ?, ?)`,
    )
    .run(
      crypto.randomUUID(),
      userId,
      movement.type ?? 'expense',
      movement.counterpartyId,
      movement.description,
      Date.parse('2026-11-01T12:00:00Z'),
    );
}

async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur');
  seedCategory(app.sqlite, ana.userId, 'groceries');
  seedContact(app.sqlite, ana.userId, 'mercadona', 'Mercadona');
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

async function importRows(
  request: ReturnType<typeof createTestApp>['request'],
  cookie: string,
  rows: Record<string, unknown>[],
  dryRun: boolean,
) {
  return request('/api/transactions/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ source: { type: 'product', id: 'product-eur' }, rows, dryRun }),
  });
}

const aRow = (over: Record<string, unknown> = {}) => ({
  type: 'expense',
  amount: 12.5,
  occurredAt: '2026-11-20',
  title: 'Mercadona',
  ...over,
});

/** Each booked movement's title and contact, in title order. */
const bookedContacts = (sqlite: DatabaseSync) =>
  (
    sqlite
      .prepare(`select title, counterparty_id from "transaction" where occurred_at = ? order by title`)
      .all(Date.parse('2026-11-20T00:00:00Z')) as { title: string; counterparty_id: string | null }[]
  ).map((row) => [row.title, row.counterparty_id]);

test('importing books each row with the contact it names, and the rest with none', async () => {
  const { request, cookie, sqlite } = await user();
  const res = await importRows(
    request,
    cookie,
    [aRow({ title: 'Mercadona', counterpartyId: 'mercadona' }), aRow({ title: 'Ikea' })],
    false,
  );
  assert.equal(res.status, 200);
  assert.deepEqual(bookedContacts(sqlite), [
    ['Ikea', null],
    ['Mercadona', 'mercadona'],
  ]);
});

test('another user’s contact is refused exactly like one that does not exist, and books nothing (ownership)', async () => {
  const { request, cookie, sqlite, signUp } = await user();
  const bea = await signUp('bea@example.com', 'password123', 'Bea');
  seedContact(sqlite, bea.userId, 'bea-mercadona', 'Mercadona');

  const foreign = await importRows(request, cookie, [aRow({ counterpartyId: 'bea-mercadona' })], false);
  const missing = await importRows(request, cookie, [aRow({ counterpartyId: 'no-such-contact' })], false);
  assert.equal(foreign.status, 404);
  assert.equal(missing.status, 404);
  assert.deepEqual(await foreign.json(), await missing.json());
  assert.equal(bookedContacts(sqlite).length, 0);
});

test('the preview proposes the contact learned for the counterparty, and a real import proposes none', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedMovement(sqlite, userId, { counterpartyId: 'mercadona', description: 'Mercadona S.A.' });

  const preview = await importRows(
    request,
    cookie,
    [aRow({ title: 'COMPRA TARJ 1234', description: 'MERCADONA s.a.' })],
    true,
  );
  assert.equal(preview.status, 200);
  const body = (await preview.json()) as {
    rows: { suggestedCounterpartyId: string | null; counterpartyId: string | null }[];
  };
  assert.equal(body.rows[0]!.suggestedCounterpartyId, 'mercadona');
  assert.equal(body.rows[0]!.counterpartyId, null);

  const booked = await importRows(
    request,
    cookie,
    [aRow({ title: 'COMPRA TARJ 1234', description: 'MERCADONA s.a.' })],
    false,
  );
  assert.equal(booked.status, 200);
  const real = (await booked.json()) as { rows: { suggestedCounterpartyId: string | null }[] };
  assert.equal(real.rows[0]!.suggestedCounterpartyId, null);
});
