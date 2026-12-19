import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { createRecurringTransfer } = await import('./create-recurring-transfer.ts');
const { deleteRecurringTransfer } = await import('./delete-recurring-transfer.ts');
const { listRecurringTransfers } = await import('./list-recurring-transfers.ts');

const seed = (sqlite: ReturnType<typeof openTestDb>['sqlite']) => {
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at)
    VALUES ('wallet-1', '${USER_ID}', 'Cash', 'COP', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('savings-1', '${USER_ID}', 'account-1', 'savings', 'Savings', 'COP', 1);
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
    VALUES ('user-2', 'Beto', 'beto@example.com', 1, 1, 1);
    INSERT INTO recurring_transfer
      (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('theirs', 'user-2', 'Their transfer', 100, 'COP', 'product-1', 'product-1', 'monthly', '2026-01-01', '2026-02-01', 1, 1);
  `);
};

const transfer = (name: string, startsOn: string) => ({
  name,
  amountCents: 200_000,
  currency: 'COP',
  from: { type: 'product' as const, id: 'product-1' },
  to: { type: 'product' as const, id: 'savings-1' },
  frequency: 'monthly' as const,
  startsOn,
});

test('the list returns only the caller rows, with both sides named and the amount in units', async () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  const db = createDb(d1);
  await createRecurringTransfer(db, USER_ID, transfer('Later', '2026-05-10'));
  await createRecurringTransfer(db, USER_ID, {
    ...transfer('Sooner', '2026-02-10'),
    to: { type: 'cash_wallet', id: 'wallet-1' },
  });

  const rows = await listRecurringTransfers(db, USER_ID);

  assert.deepEqual(
    rows.map((row) => row.name),
    ['Sooner', 'Later'],
  );
  assert.deepEqual(rows[0]?.to, { type: 'cash_wallet', id: 'wallet-1', name: 'Cash' });
  assert.deepEqual(rows[1]?.from, { type: 'product', id: 'product-1', name: 'Card' });
  assert.equal(rows[1]?.amount, 2000);
  assert.equal(rows[1]?.currency, 'COP');
  assert.equal(rows[1]?.frequency, 'monthly');
  assert.equal(rows[1]?.startsOn, '2026-05-10');
  assert.equal(rows[1]?.nextDueOn, '2026-05-10');
});

test('deleting a recurring transfer removes exactly that row', async () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  const db = createDb(d1);
  const kept = await createRecurringTransfer(db, USER_ID, transfer('Kept', '2026-02-10'));
  const gone = await createRecurringTransfer(db, USER_ID, transfer('Gone', '2026-03-10'));

  await deleteRecurringTransfer(db, USER_ID, gone.id);

  assert.deepEqual(
    (await listRecurringTransfers(db, USER_ID)).map((row) => row.id),
    [kept.id],
  );
});

test("another user's recurring transfer is not found and is left alone", async () => {
  const { sqlite, d1 } = openTestDb();
  seed(sqlite);
  const db = createDb(d1);

  await assert.rejects(deleteRecurringTransfer(db, USER_ID, 'theirs'), {
    code: 'recurring_transfer_not_found',
    status: 404,
  });

  const row = sqlite.prepare("SELECT id FROM recurring_transfer WHERE id = 'theirs'").get();
  assert.ok(row);
});
