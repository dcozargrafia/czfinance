import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getCounterparty } = await import('./get-counterparty.ts');

test('the contact aggregates share a D1 batch and keep their distinct date scopes', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES ('contact', 'user-1', 'Shop', 'business', 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id,
      counterparty_id, occurred_at, created_at)
    VALUES
      ('before', 'user-1', 'expense', 900, 'COP', 'product-1', 'category-1', 'contact', ${Date.parse('2026-10-01T04:59:59Z')}, 1),
      ('inside', 'user-1', 'expense', 300, 'COP', 'product-1', 'category-1', 'contact', ${Date.parse('2026-10-01T05:00:00Z')}, 1),
      ('end', 'user-1', 'expense', 600, 'COP', 'product-1', 'category-1', 'contact', ${Date.parse('2026-11-01T05:00:00Z')}, 1);
  `);
  const batch = mock.method(d1, 'batch');

  const contact = await getCounterparty(createDb(d1), USER_ID, 'en', 'contact', {
    from: '2026-10-01',
    to: '2026-11-01',
  });

  assert.deepEqual(contact.totals, [{ currency: 'COP', spent: 18, received: 0, average: 6 }]);
  assert.deepEqual(contact.monthly, [{ month: '2026-10', currency: 'COP', spent: 3, received: 0 }]);
  assert.deepEqual(contact.byCategory, [
    { categoryId: 'category-1', name: 'Food', kind: 'expense', currency: 'COP', amount: 3, movements: 1 },
  ]);
  assert.deepEqual(
    batch.mock.calls.map(({ arguments: [queries] }) => queries.length),
    [3],
  );
});

test('a contact detail leaves an excluded movement out of its totals, count and breakdowns', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES ('contact', 'user-1', 'Shop', 'business', 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id,
      counterparty_id, excluded, occurred_at, created_at)
    VALUES
      ('counted', 'user-1', 'expense', 300, 'COP', 'product-1', 'category-1', 'contact', 0, ${Date.parse('2026-10-10T12:00:00Z')}, 1),
      ('excluded', 'user-1', 'expense', 900, 'COP', 'product-1', 'category-1', 'contact', 1, ${Date.parse('2026-10-11T12:00:00Z')}, 1),
      ('excluded-income', 'user-1', 'income', 500, 'COP', 'product-1', 'category-1', 'contact', 1, ${Date.parse('2026-10-12T12:00:00Z')}, 1);
  `);

  const contact = await getCounterparty(createDb(d1), USER_ID, 'en', 'contact', {});

  assert.deepEqual(contact.totals, [{ currency: 'COP', spent: 3, received: 0, average: 3 }]);
  assert.equal(contact.movements, 1);
  assert.deepEqual(contact.monthly, [{ month: '2026-10', currency: 'COP', spent: 3, received: 0 }]);
  assert.deepEqual(contact.byCategory, [
    { categoryId: 'category-1', name: 'Food', kind: 'expense', currency: 'COP', amount: 3, movements: 1 },
  ]);
});
