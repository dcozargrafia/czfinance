import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';

// Readable titles (issue #131): an imported row is booked with the title the user gave it, the
// statement's text is kept beside it, the preview proposes the title learned for that statement,
// and the duplicate check and the contact suggestion read the statement's text, renamed or not.

function seedSettings(sqlite: DatabaseSync, userId: string) {
  sqlite
    .prepare(
      `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at) VALUES (?, 'ES', 'en', 'UTC', 'EUR', 1)`,
    )
    .run(userId);
  sqlite.prepare(`INSERT INTO user_currency (user_id, code, created_at) VALUES (?, 'EUR', 1)`).run(userId);
}

function seedProduct(sqlite: DatabaseSync, userId: string, id: string) {
  sqlite.prepare(`INSERT INTO bank (id, user_id, name, created_at) VALUES (?, ?, 'Bank', 1)`).run(`bank-${id}`, userId);
  sqlite
    .prepare(`INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES (?, ?, ?, 'Checking', 1)`)
    .run(`account-${id}`, userId, `bank-${id}`);
  sqlite
    .prepare(
      `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES (?, ?, ?, 'checking', 'Main', 'EUR', 1)`,
    )
    .run(id, userId, `account-${id}`);
}

async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur');
  app.sqlite
    .prepare(`INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('food', ?, 'Food', 'expense', 1)`)
    .run(ana.userId);
  app.sqlite
    .prepare(
      `INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES ('mercadona', ?, 'Mercadona', 'business', 1)`,
    )
    .run(ana.userId);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

type PreviewRow = {
  title: string | null;
  suggestedTitle: string | null;
  suggestedCounterpartyId: string | null;
  duplicate: boolean;
  possibleDuplicate: boolean;
};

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
  return (await res.json()) as { created: number; rows: PreviewRow[] };
}

const STATEMENT = 'PAGO MOVIL EN MERCADONA HOSPI, VALENCIA ES, TARJ. :*802518';

const aRow = (over: Record<string, unknown> = {}) => ({
  type: 'expense',
  amount: 12.5,
  occurredAt: '2026-11-20',
  title: STATEMENT,
  ...over,
});

const booked = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(`select title, statement_title from "transaction" order by occurred_at, title`)
    .all()
    .map((row) => ({ ...row }));

test('a renamed row is booked with the title the user gave, and the statement text is kept beside it', async () => {
  const { request, cookie, sqlite } = await user();
  await importRows(request, cookie, [aRow({ title: 'Mercadona', statementTitle: STATEMENT })], false);
  assert.deepEqual(booked(sqlite), [{ title: 'Mercadona', statement_title: STATEMENT }]);
});

test('a row the user did not rename keeps the statement text as its title', async () => {
  const { request, cookie, sqlite } = await user();
  await importRows(request, cookie, [aRow()], false);
  assert.deepEqual(booked(sqlite), [{ title: STATEMENT, statement_title: STATEMENT }]);
});

test('the preview proposes the title the user gave the same statement, and nothing when none was learned', async () => {
  const { request, cookie } = await user();
  await importRows(request, cookie, [aRow({ title: 'Mercadona', statementTitle: STATEMENT })], false);

  const preview = await importRows(
    request,
    cookie,
    [
      // Another card number and another day: the same merchant to the learning rule.
      aRow({ occurredAt: '2026-11-27', title: 'PAGO MOVIL EN MERCADONA HOSPI, VALENCIA ES, TARJ. :*114477' }),
      aRow({ occurredAt: '2026-11-27', title: 'COMPRA IKEA VALENCIA' }),
    ],
    true,
  );
  assert.equal(preview.rows[0]!.suggestedTitle, 'Mercadona');
  assert.equal(preview.rows[0]!.title, 'PAGO MOVIL EN MERCADONA HOSPI, VALENCIA ES, TARJ. :*114477');
  assert.equal(preview.rows[1]!.suggestedTitle, null);
});

test('a movement left with its statement text teaches no title, so the raw text never outvotes a rename', async () => {
  const { request, cookie } = await user();
  await importRows(
    request,
    cookie,
    [
      aRow({ occurredAt: '2026-11-01' }),
      aRow({ occurredAt: '2026-11-02', amount: 3 }),
      aRow({ occurredAt: '2026-11-03', title: 'Mercadona', statementTitle: STATEMENT }),
    ],
    false,
  );
  const preview = await importRows(request, cookie, [aRow({ occurredAt: '2026-11-27' })], true);
  assert.equal(preview.rows[0]!.suggestedTitle, 'Mercadona');
});

test('renaming a movement later in the ledger teaches the title too', async () => {
  const { request, cookie, sqlite } = await user();
  await importRows(request, cookie, [aRow()], false);
  sqlite.prepare(`update "transaction" set title = 'Mercadona'`).run();

  const preview = await importRows(request, cookie, [aRow({ occurredAt: '2026-11-27' })], true);
  assert.equal(preview.rows[0]!.suggestedTitle, 'Mercadona');
});

test('the duplicate check gives the same verdict whether the title was renamed or not', async () => {
  const { request, cookie } = await user();
  await importRows(request, cookie, [aRow({ title: 'Mercadona', statementTitle: STATEMENT })], false);

  // The same statement line again, as it comes, and renamed to something else.
  const again = await importRows(request, cookie, [aRow(), aRow({ title: 'Súper', statementTitle: STATEMENT })], true);
  assert.deepEqual(
    again.rows.map((row) => [row.duplicate, row.possibleDuplicate]),
    [
      [true, false],
      [true, false],
    ],
  );
});

test('the contact suggestion reads the statement text, renamed or not', async () => {
  const { request, cookie, sqlite } = await user();
  await importRows(
    request,
    cookie,
    [aRow({ title: 'Mercadona', statementTitle: STATEMENT, counterpartyId: 'mercadona' })],
    false,
  );
  assert.deepEqual(booked(sqlite), [{ title: 'Mercadona', statement_title: STATEMENT }]);

  const preview = await importRows(request, cookie, [aRow({ occurredAt: '2026-11-27' })], true);
  assert.equal(preview.rows[0]!.suggestedCounterpartyId, 'mercadona');
});
