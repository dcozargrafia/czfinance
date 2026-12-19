import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { createTransaction } = await import('../transactions/create-transaction.ts');
const { createTransfer, transferRows } = await import('./create-transfer.ts');

const sentAt = '2026-10-02T12:00:00.000Z';
const receivedAt = new Date('2026-10-04T12:00:00.000Z');
const payment = {
  from: { type: 'product', id: 'product-1' },
  to: { type: 'card', id: 'card-1' },
  amount: 600,
  receivedAmount: 50,
  debtCurrency: 'USD',
  sentAt,
} as const;

const setup = () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`INSERT INTO user_currency (user_id, code, created_at) VALUES ('${USER_ID}', 'USD', 1)`);
  const db = createDb(d1);
  const charge = (occurredAt: string, primaryAmount: number) =>
    createTransaction(db, USER_ID, {
      type: 'expense',
      amount: 100,
      source: payment.to,
      currency: 'USD',
      primaryAmount,
      categoryId: 'category-1',
      occurredAt,
    });
  return { db, charge };
};

test('foreign card payments price charges through receipt, not through the end of the ledger', async () => {
  const { db, charge } = setup();
  await charge('2026-10-01T12:00:00.000Z', 1000);
  await charge('2026-10-03T12:00:00.000Z', 2000);
  await charge('2026-10-05T12:00:00.000Z', 6000);

  assert.equal((await createTransfer(db, USER_ID, payment)).fxDifference, 100);
  const result = await transferRows(db, USER_ID, 'receipt', payment, { receivedAt });
  // The prior $50 payment released 500; $150 then carries 2500 of basis.
  assert.equal(result.values.costBasisCents, 83_333);
});

test('a pending payment reserves its units and basis for the next payment', async () => {
  const { db, charge } = setup();
  await charge('2026-10-01T12:00:00.000Z', 1000);

  const pending = { ...payment, amount: 900, receivedAmount: 75, inTransit: true };
  assert.equal((await createTransfer(db, USER_ID, pending)).fxDifference, 150);
  assert.equal(
    (await createTransfer(db, USER_ID, { ...pending, sentAt: '2026-10-03T12:00:00.000Z' })).fxDifference,
    50,
  );
});

test('an explicit receipt cannot precede the send', async () => {
  const { db } = setup();
  await assert.rejects(
    transferRows(db, USER_ID, 'receipt', payment, { receivedAt: new Date('2026-10-01T12:00:00.000Z') }),
    { code: 'invalid_input', status: 400 },
  );
});
