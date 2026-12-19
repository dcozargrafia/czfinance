import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { updateProduct } = await import('./update-product.ts');

function setup() {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO user_currency (user_id, code, created_at) VALUES
      ('user-1', 'COP', 1), ('user-1', 'USD', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('target', 'user-1', 'account-1', 'checking', 'Target', 'COP', 1);
  `);
  return { sqlite, db: createDb(d1) };
}

for (const [reference, insert] of [
  [
    'a transaction',
    `
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at, created_at)
    VALUES ('income-1', 'user-1', 'income', 100, 'COP', 'target', 'category-1', 1, 1)
  `,
  ],
  [
    'a balance adjustment',
    `
    INSERT INTO balance_adjustment (id, user_id, product_id, currency, observed_balance_cents, delta_cents, adjusted_at, created_at)
    VALUES ('adjustment-1', 'user-1', 'target', 'COP', 100, 100, 1, 1)
  `,
  ],
  ...['outgoing', 'incoming'].map(
    (direction) =>
      [
        `an ${direction} transfer`,
        `
    INSERT INTO transfer (id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency,
                          received_amount_cents, received_currency, sent_at, created_at)
    VALUES ('transfer-1', 'user-1', ${direction === 'outgoing' ? "'target', 'product-1'" : "'product-1', 'target'"},
            100, 'COP', 100, 'COP', 1, 1)
  `,
      ] as const,
  ),
  [
    'a card',
    `
    INSERT INTO card (id, user_id, product_id, kind, name, created_at)
    VALUES ('card-2', 'user-1', 'target', 'debit', 'Debit', 1)
  `,
  ],
] as const) {
  test(`product currency is locked by ${reference}`, async () => {
    const { sqlite, db } = setup();
    sqlite.exec(insert);

    await assert.rejects(updateProduct(db, USER_ID, 'target', { currency: 'USD' }), {
      code: 'product_currency_locked',
      status: 409,
    });
    const edited = await updateProduct(db, USER_ID, 'target', { currency: 'COP', name: 'Renamed' });
    assert.equal(edited.currency, 'COP');
    assert.equal(edited.name, 'Renamed');
  });
}

test('a pristine product can change to an enabled currency', async () => {
  const { db } = setup();

  assert.equal((await updateProduct(db, USER_ID, 'target', { currency: 'USD' })).currency, 'USD');
});

test('a pocket and its parent still cannot change currency', async () => {
  const { sqlite, db } = setup();
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, parent_product_id, created_at)
    VALUES ('pocket', 'user-1', 'account-1', 'pocket', 'Pocket', 'COP', 'target', 1)
  `);

  for (const id of ['target', 'pocket']) {
    await assert.rejects(updateProduct(db, USER_ID, id, { currency: 'USD' }), {
      code: 'pocket_currency_mismatch',
      status: 400,
    });
  }
});
