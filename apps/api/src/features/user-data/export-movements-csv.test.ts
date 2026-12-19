import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';

/** Reads an RFC 4180 CSV body: quoted fields keep commas, quotes and newlines. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\r' && text[index + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      index += 1;
    } else {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

test('GET /api/user-data/export/movements.csv exports the caller’s movements with resolved names (S3)', async () => {
  const { sqlite, request, signUp } = createTestApp();
  const { userId, cookie } = await signUp('ana@example.com', 'password123', 'Ana');

  const at = (iso: string) => Date.parse(iso);
  sqlite
    .prepare(
      `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at)
       VALUES (?, 'CO', 'en', 'America/Bogota', 'COP', 1)`,
    )
    .run(userId);
  sqlite.prepare(`INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-1', ?, 'Bank', 1)`).run(userId);
  sqlite
    .prepare(
      `INSERT INTO bank_account (id, user_id, bank_id, name, created_at)
       VALUES ('account-1', ?, 'bank-1', 'Checking', 1)`,
    )
    .run(userId);
  sqlite
    .prepare(
      `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
       VALUES ('product-1', ?, 'account-1', 'checking', 'Cuenta, "A"', 'COP', 1)`,
    )
    .run(userId);
  sqlite
    .prepare(
      `INSERT INTO cash_wallet (id, user_id, name, currency, created_at)
       VALUES ('wallet-1', ?, '+Efectivo', 'COP', 1)`,
    )
    .run(userId);
  sqlite
    .prepare(
      `INSERT INTO category (id, user_id, name, kind, created_at)
       VALUES ('cat-dining', ?, 'Café', 'expense', 1)`,
    )
    .run(userId);
  sqlite
    .prepare(
      `INSERT INTO category (id, user_id, kind, system_key, created_at)
       VALUES ('cat-other-income', ?, 'income', 'other_income', 1)`,
    )
    .run(userId);
  sqlite
    .prepare(
      `INSERT INTO category (id, user_id, kind, system_key, created_at)
       VALUES ('cat-fees', ?, 'expense', 'bank_fees', 1)`,
    )
    .run(userId);
  sqlite
    .prepare(
      `INSERT INTO counterparty (id, user_id, name, kind, created_at)
       VALUES ('cp-1', ?, '=HYPERLINK("http://evil")', 'business', 1)`,
    )
    .run(userId);
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, counterparty_id,
        title, description, occurred_at, created_at)
       VALUES ('t-1', ?, 'expense', 123456, 'COP', 'product-1', 'cat-dining', 'cp-1',
        'Lunch', ?, ?, 1)`,
    )
    .run(userId, 'Line1\nLine2, "quoted"', at('2026-03-15T17:00:00Z'));
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, cash_wallet_id, category_id,
        title, occurred_at, created_at)
       VALUES ('t-2', ?, 'income', 50000, 'COP', 'wallet-1', 'cat-other-income',
        '=1+1', ?, 1)`,
    )
    .run(userId, at('2026-03-16T17:00:00Z'));
  sqlite
    .prepare(
      `INSERT INTO transfer (id, user_id, from_product_id, to_cash_wallet_id, sent_amount_cents, sent_currency,
        received_amount_cents, received_currency, note, sent_at, received_at, created_at)
       VALUES ('tr-1', ?, 'product-1', 'wallet-1', 20000, 'COP', 20000, 'COP', '+Transfer', ?, ?, 1)`,
    )
    .run(userId, at('2026-03-14T17:00:00Z'), at('2026-03-14T17:00:00Z'));
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, transfer_id,
        title, occurred_at, created_at)
       VALUES ('t-3', ?, 'expense', 1000, 'COP', 'product-1', 'cat-fees', 'tr-1',
        'Fee', ?, 1)`,
    )
    .run(userId, at('2026-03-14T18:00:00Z'));

  // Another user's movement must not appear.
  const other = await signUp('beto@example.com', 'password123', 'Beto');
  sqlite
    .prepare(
      `INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('cat-other', ?, 'Theirs', 'expense', 1)`,
    )
    .run(other.userId);
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, cash_wallet_id, category_id,
        title, occurred_at, created_at)
       VALUES ('t-other', ?, 'expense', 99900, 'COP', 'wallet-1', 'cat-other', 'Not mine', ?, 1)`,
    )
    .run(other.userId, at('2026-03-15T17:00:00Z'));

  const res = await request('/api/user-data/export/movements.csv', { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /^text\/csv; charset=utf-8$/);
  assert.match(
    res.headers.get('content-disposition') ?? '',
    /^attachment; filename="czfinance-movements-\d{4}-\d{2}-\d{2}\.csv"$/,
  );

  const bytes = new Uint8Array(await res.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM for Excel');
  const text = new TextDecoder('utf-8', { ignoreBOM: true, fatal: false }).decode(bytes);
  assert.ok(text.startsWith('\uFEFFdate,kind,type,amount,currency,account,category,counterparty,description\r\n'));

  const parsed = parseCsv(text.slice(1));
  assert.deepEqual(parsed[0], [
    'date',
    'kind',
    'type',
    'amount',
    'currency',
    'account',
    'category',
    'counterparty',
    'description',
  ]);

  const rows = parsed
    .slice(1)
    .map((cells) => cells.join(' | '))
    .sort();
  assert.deepEqual(rows, [
    `2026-03-14 | transaction | expense | 10 | COP | Cuenta, "A" | Bank fees |  | Fee`,
    `2026-03-14 | transfer | in | 200 | COP | '+Efectivo |  |  | '+Transfer`,
    `2026-03-14 | transfer | out | 200 | COP | Cuenta, "A" |  |  | '+Transfer`,
    `2026-03-15 | transaction | expense | 1234.56 | COP | Cuenta, "A" | Café | '=HYPERLINK("http://evil") | Line1\nLine2, "quoted"`,
    `2026-03-16 | transaction | income | 500 | COP | '+Efectivo | Other income |  | '=1+1`,
  ]);
});
