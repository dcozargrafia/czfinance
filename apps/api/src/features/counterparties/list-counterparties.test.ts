import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';
import { escapeLike } from './escape-like.ts';

const { createDb } = await import('../../db.ts');
const { listCounterparties } = await import('./list-counterparties.ts');

test('a wildcard in the search is a literal sign, not a match for everything', () => {
  assert.equal(escapeLike('%'), '\\%');
  assert.equal(escapeLike('_'), '\\_');
  assert.equal(escapeLike('\\'), '\\\\');
});

test('the rest of the search is left alone', () => {
  assert.equal(escapeLike('Web Sunday'), 'Web Sunday');
  assert.equal(escapeLike('100% café'), '100\\% café');
});

test('a contact list leaves an excluded movement out of its totals and movement count', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES ('contact', 'user-1', 'Shop', 'business', 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, counterparty_id, excluded, occurred_at, created_at) VALUES
      ('counted-expense', 'user-1', 'expense', 1000, 'COP', 'product-1', 'category-1', 'contact', 0, ${Date.parse('2026-10-02T15:00:00Z')}, 1),
      ('counted-income', 'user-1', 'income', 2000, 'COP', 'product-1', 'category-1', 'contact', 0, ${Date.parse('2026-10-03T15:00:00Z')}, 1),
      ('excluded-expense', 'user-1', 'expense', 5000, 'COP', 'product-1', 'category-1', 'contact', 1, ${Date.parse('2026-10-04T15:00:00Z')}, 1),
      ('excluded-income', 'user-1', 'income', 7000, 'COP', 'product-1', 'category-1', 'contact', 1, ${Date.parse('2026-10-05T15:00:00Z')}, 1);
  `);

  const [contact] = await listCounterparties(createDb(d1), USER_ID);

  assert.deepEqual(contact?.totals, [{ currency: 'COP', spent: 10, received: 20 }]);
  assert.equal(contact?.movements, 2);
});
