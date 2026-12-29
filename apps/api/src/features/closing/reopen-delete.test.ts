import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  beforeNextBatch,
  CARD,
  codeOf,
  DEBIT,
  openLedger,
  OTHER,
  PRODUCT,
  USER_ID,
  WALLET,
} from './closing.fixture.ts';

const { closeSource } = await import('./close-source.ts');
const { deleteSource } = await import('./delete-source.ts');
const { getClosingState } = await import('./get-closing-state.ts');
const { reopenSource } = await import('./reopen-source.ts');
const { adjustBalance } = await import('../balance-adjustments/adjust-balance.ts');
const { moveGuestData } = await import('../demo/move-guest-data.ts');

test('reopening an account brings back the cards that closed with it, not the one closed before', async () => {
  const { db, sqlite, closedAt } = openLedger();
  sqlite.exec(`UPDATE card SET closed_at = 5 WHERE id = 'debit-1'`);
  await closeSource(db, USER_ID, PRODUCT);

  await reopenSource(db, USER_ID, PRODUCT);

  assert.equal(closedAt('product', 'product-1'), null);
  assert.equal(closedAt('card', 'card-1'), null);
  assert.equal(closedAt('card', 'debit-1'), 5);
  await reopenSource(db, USER_ID, DEBIT);
  assert.equal(closedAt('card', 'debit-1'), null);
});

test('a card or a pocket does not reopen while its account is closed', async () => {
  const { db, sqlite, closedAt } = openLedger();
  sqlite.exec(`INSERT INTO product (id, user_id, bank_account_id, type, name, currency, parent_product_id, closed_at, created_at)
    VALUES ('pocket-1', '${USER_ID}', 'account-1', 'pocket', 'Trips', 'COP', 'product-1', 5, 3)`);
  await closeSource(db, USER_ID, PRODUCT);
  const pocket = { type: 'product', id: 'pocket-1' } as const;

  assert.equal(await codeOf(reopenSource(db, USER_ID, CARD)), 'source_parent_closed');
  assert.equal(await codeOf(reopenSource(db, USER_ID, pocket)), 'source_parent_closed');
  assert.ok(closedAt('card', 'card-1'));
  await reopenSource(db, USER_ID, PRODUCT);
  await reopenSource(db, USER_ID, pocket);
  assert.equal(closedAt('product', 'pocket-1'), null);
});

test('an account with only its opening balance is deleted with it, and its empty bank account', async () => {
  const { db, count, sqlite } = openLedger();
  await adjustBalance(db, USER_ID, { source: OTHER, observedBalance: 150 });
  assert.equal(count('balance_adjustment'), 1);
  const state = await getClosingState(db, USER_ID, OTHER);
  assert.equal(state.deletable, true);
  assert.equal(state.emptiesBank, null);

  await deleteSource(db, USER_ID, OTHER);

  assert.equal(count('balance_adjustment'), 0);
  assert.equal(count('product'), 1);
  assert.deepEqual(
    sqlite
      .prepare('SELECT id FROM bank_account')
      .all()
      .map((row) => row.id),
    ['account-1'],
  );
  assert.equal(count('bank'), 1);
});

test('the last account of a bank takes the empty bank with it, and the state says so', async () => {
  const { db, count } = openLedger();
  await deleteSource(db, USER_ID, OTHER);
  await deleteSource(db, USER_ID, CARD);
  await deleteSource(db, USER_ID, DEBIT);
  assert.equal((await getClosingState(db, USER_ID, PRODUCT)).emptiesBank, 'Bank');

  await deleteSource(db, USER_ID, PRODUCT);
  assert.deepEqual([count('product'), count('bank_account'), count('bank')], [0, 0, 0]);
});

test('an account with cards or pockets is not deleted, even with no history', async () => {
  const { db, count } = openLedger();
  const state = await getClosingState(db, USER_ID, PRODUCT);
  assert.equal(state.hasHistory, false);
  assert.equal(state.deletable, false);
  assert.deepEqual(state.children, [
    { id: 'card-1', name: 'Visa' },
    { id: 'debit-1', name: 'Debit' },
  ]);
  assert.equal(await codeOf(deleteSource(db, USER_ID, PRODUCT)), 'source_not_deletable');
  assert.deepEqual([count('product'), count('card')], [2, 2]);
});

const adjustment = `INSERT INTO balance_adjustment (id, user_id, product_id, currency, observed_balance_cents, delta_cents, is_opening, adjusted_at, created_at)
  VALUES ('adjustment-1', '${USER_ID}', 'product-2', 'COP', 0, 0, 0, 1, 1)`;
const HISTORY: [name: string, sql: string][] = [
  [
    'a movement',
    `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at)
     VALUES ('m', '${USER_ID}', 'expense', 1, 'COP', 'product-2', 'category-1', 1, 1)`,
  ],
  [
    'a transfer',
    `INSERT INTO transfer (id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, created_at)
     VALUES ('t', '${USER_ID}', 'product-1', 'product-2', 1, 'COP', 1, 'COP', 1, 1)`,
  ],
  [
    'a movement kept by a converted transfer',
    `INSERT INTO transfer (id, user_id, from_product_id, to_cash_wallet_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, converted_from, sent_at, created_at)
     VALUES ('t', '${USER_ID}', 'product-1', 'wallet-1', 1, 'COP', 1, 'COP', '{"movements":[{"productId":"product-2"}]}', 1, 1)`,
  ],
  ['a correction of its balance', adjustment],
  [
    'a stopped recurring expense',
    `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
     VALUES ('r', '${USER_ID}', 'Gym', 1, 'COP', 'product-2', 'category-1', 'monthly', '2026-01-01', '2026-02-01', 0, 1)`,
  ],
  [
    'a stopped recurring transfer',
    `INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at)
     VALUES ('r', '${USER_ID}', 'Save', 1, 'COP', 'product-2', 'product-1', 'monthly', '2026-01-01', '2026-02-01', 0, 1)`,
  ],
  [
    'a document',
    `INSERT INTO document (id, user_id, product_id, name, content_type, size_bytes, r2_key, created_at)
     VALUES ('d', '${USER_ID}', 'product-2', 'Terms', 'application/pdf', 1, 'key', 1)`,
  ],
  [
    'a bank link',
    `INSERT INTO bank_connection (id, user_id, aspsp_name, aspsp_country, status, created_at) VALUES ('c', '${USER_ID}', 'Bank', 'CO', 'active', 1);
     INSERT INTO bank_account_link (id, user_id, connection_id, identification_hash, eb_account_uid, currency, product_id)
     VALUES ('l', '${USER_ID}', 'c', 'hash', 'uid', 'COP', 'product-2')`,
  ],
];

for (const [name, insert] of HISTORY) {
  test(`${name} is history: the account and its opening balance stay`, async () => {
    const { db, sqlite, count } = openLedger();
    await adjustBalance(db, USER_ID, { source: OTHER, observedBalance: 150 });
    sqlite.exec(insert);
    const adjustments = count('balance_adjustment');

    const state = await getClosingState(db, USER_ID, OTHER);
    assert.equal(state.hasHistory, true);
    assert.equal(state.deletable, false);
    assert.equal(await codeOf(deleteSource(db, USER_ID, OTHER)), 'source_not_deletable');
    assert.deepEqual([count('product'), count('bank_account'), count('balance_adjustment')], [2, 2, adjustments]);
  });
}

test('a card with a recorded statement is not deleted, and the statement stays', async () => {
  const { db, sqlite, count } = openLedger();
  sqlite.exec(`INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at)
    VALUES ('statement-1', '${USER_ID}', 'card-1', '2026-09-30', '2026-10-20', 5000, 1)`);
  assert.equal(await codeOf(deleteSource(db, USER_ID, CARD)), 'source_not_deletable');
  assert.deepEqual([count('card'), count('card_statement')], [2, 1]);
});

test('a movement that lands before the delete keeps the wallet', async () => {
  const { db, d1, movement, count } = openLedger();
  beforeNextBatch(d1, () => void movement('cash_wallet_id', 'wallet-1', 'income', 100));
  assert.equal(await codeOf(deleteSource(db, USER_ID, WALLET)), 'source_not_deletable');
  assert.equal(count('cash_wallet'), 1);
});

test('a guest that signs up keeps its closed accounts closed', async () => {
  const { db, sqlite, closedAt } = openLedger();
  await closeSource(db, USER_ID, PRODUCT);
  const before = closedAt('product', 'product-1');
  sqlite.exec(
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Ana', 'ana2@example.com', 1, 1, 1)`,
  );
  await moveGuestData(db, USER_ID, 'user-2');
  assert.equal(closedAt('product', 'product-1'), before);
  await reopenSource(db, 'user-2', PRODUCT);
  assert.equal(closedAt('card', 'card-1'), null);
});
