import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { listTransfers } = await import('./list-transfers.ts');

test('a page of 100 transfers fetches only its linked FX within the D1 parameter limit', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO category (id, user_id, kind, system_key, created_at) VALUES ('loss', 'user-1', 'expense', 'fx_loss', 1);
  `);
  const addTransfer = sqlite.prepare(`
    INSERT INTO transfer (id, user_id, from_product_id, to_card_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, sent_at, created_at)
    VALUES (?, 'user-1', 'product-1', 'card-1', 1000, 'COP', 1000, 'COP', ?, 1)
  `);
  const addFx = sqlite.prepare(`
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id,
      transfer_id, occurred_at, created_at)
    VALUES (?, 'user-1', 'expense', 200, 'COP', 'product-1', 'loss', ?, ?, 1)
  `);
  for (let i = 0; i <= 100; i++) {
    const id = `transfer-"${i}"`;
    addTransfer.run(id, i);
    addFx.run(`fx-${i}`, id, i);
  }
  const prepare = mock.method(d1, 'prepare');

  const rows = await listTransfers(createDb(d1), USER_ID, { limit: 100 });

  assert.equal(rows.length, 100);
  assert.equal(rows.at(-1)?.id, 'transfer-"1"');
  assert.ok(rows.every((row) => row.sentAmount === 12 && row.fxDifference === 2));
  const fxQuery = prepare.mock.calls.find(({ arguments: [sql] }) => sql.includes('from "transaction"'));
  assert.match(fxQuery?.arguments[0] ?? '', /"transfer_id" in \(/i);
});

test('transfer types match the unfiltered listing even when the match is older than the page', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-2', 'user-1', 'Other bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES
      ('account-2', 'user-1', 'bank-2', 'Checking', 1), ('account-3', 'user-1', 'bank-1', 'Savings', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES
      ('same-bank', 'user-1', 'account-3', 'savings', 'Savings', 'COP', 1),
      ('other-bank', 'user-1', 'account-2', 'checking', 'Checking', 'COP', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES
      ('wallet-1', 'user-1', 'Cash', 'COP', 1), ('wallet-2', 'user-1', 'Other cash', 'COP', 1);
    INSERT INTO transfer (id, user_id, from_product_id, from_cash_wallet_id, to_product_id, to_cash_wallet_id,
      to_card_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, created_at)
    VALUES
      ('same-bank', 'user-1', 'product-1', NULL, 'same-bank', NULL, NULL, 100, 'COP', 100, 'COP', 1, 1),
      ('other-bank', 'user-1', 'product-1', NULL, 'other-bank', NULL, NULL, 100, 'COP', 100, 'COP', 2, 1),
      ('withdrawal', 'user-1', 'product-1', NULL, NULL, 'wallet-1', NULL, 100, 'COP', 100, 'COP', 3, 1),
      ('deposit', 'user-1', NULL, 'wallet-1', 'product-1', NULL, NULL, 100, 'COP', 100, 'COP', 4, 1),
      ('cash-exchange', 'user-1', NULL, 'wallet-1', NULL, 'wallet-2', NULL, 100, 'COP', 100, 'COP', 5, 1),
      ('card-payment', 'user-1', NULL, 'wallet-1', NULL, NULL, 'card-1', 100, 'COP', 100, 'COP', 6, 1);
  `);
  const db = createDb(d1);
  const rows = await listTransfers(db, USER_ID, {});

  assert.equal(rows.length, 6);
  assert.equal(new Set(rows.map((row) => row.type)).size, 6);
  for (const row of rows.toReversed()) {
    assert.deepEqual(await listTransfers(db, USER_ID, { type: row.type, limit: 1 }), [row]);
  }
});

test('an empty transfer page does not query linked FX transactions', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const prepare = mock.method(d1, 'prepare');

  assert.deepEqual(await listTransfers(createDb(d1), USER_ID, { type: 'deposit' }), []);
  assert.equal(prepare.mock.callCount(), 1);
});

test('a transfer the inbox booked says so, and a converted one stays converted only (S5)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO transfer (id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, sent_at, converted_from, created_at)
    VALUES
      ('inbox-1', 'user-1', 'product-1', 'product-1', 100, 'COP', 100, 'COP', 1, NULL, 1),
      ('converted-1', 'user-1', 'product-1', 'product-1', 100, 'COP', 100, 'COP', 2, '{"movements":[]}', 1);
    INSERT INTO bank_connection (id, user_id, aspsp_name, aspsp_country, status, created_at)
    VALUES ('connection-1', 'user-1', 'Openbank', 'ES', 'active', 1);
    INSERT INTO bank_account_link (id, user_id, connection_id, identification_hash, eb_account_uid, currency)
    VALUES ('link-1', 'user-1', 'connection-1', 'hash-1', 'uid-1', 'COP');
    INSERT INTO bank_sync_row (id, user_id, link_id, external_id, type, amount_cents, booked_on, status, transfer_id, created_at)
    VALUES ('row-out', 'user-1', 'link-1', 'ref-out', 'expense', 100, '2026-11-20', 'accepted', 'inbox-1', 1);
    UPDATE transfer SET bank_lines = json_array(
      json_object('side', 'from', 'day', '2026-11-20', 'amountCents', 100, 'title', NULL, 'description', NULL,
        'hasBankId', json('true'), 'booked', json('true'))) WHERE id = 'inbox-1';
  `);

  const rows = await listTransfers(createDb(d1), USER_ID, {});

  assert.deepEqual(
    rows.map((row) => [row.id, row.converted, row.fromInbox]),
    [
      ['converted-1', true, false],
      ['inbox-1', false, true],
    ],
  );
});
