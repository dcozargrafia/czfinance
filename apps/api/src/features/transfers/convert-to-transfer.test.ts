import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { createTransaction } = await import('../transactions/create-transaction.ts');
const { listTransactions } = await import('../transactions/list-transactions.ts');
const { getBalances } = await import('../balances/get-balances.ts');
const { createTransfer } = await import('./create-transfer.ts');
const { convertToTransfer } = await import('./convert-to-transfer.ts');
const { undoTransferConversion } = await import('./undo-transfer-conversion.ts');
const { listTransfers } = await import('./list-transfers.ts');

const occurredAt = '2026-10-02T15:00:00.000Z';

/** The seeded world (one COP checking product, one COP credit card) plus a second product, cash and income. */
const setup = () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
      VALUES ('product-2', '${USER_ID}', 'account-1', 'savings', 'Savings', 'COP', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
      VALUES ('product-3', '${USER_ID}', 'account-1', 'savings', 'Dollars', 'USD', 1);
    INSERT INTO cash_wallet (id, user_id, name, currency, created_at)
      VALUES ('wallet-1', '${USER_ID}', 'Wallet', 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at)
      VALUES ('category-2', '${USER_ID}', 'Salary', 'income', 1);
  `);
  const db = createDb(d1);
  const spend = async (amount: number, over: Record<string, unknown> = {}) =>
    createTransaction(db, USER_ID, {
      type: 'expense',
      amount,
      source: { type: 'product', id: 'product-1' },
      categoryId: 'category-1',
      occurredAt,
      ...over,
    });
  const earn = async (amount: number, over: Record<string, unknown> = {}) =>
    createTransaction(db, USER_ID, {
      type: 'income',
      amount,
      source: { type: 'product', id: 'product-2' },
      categoryId: 'category-2',
      occurredAt,
      ...over,
    });
  return { db, sqlite, spend, earn };
};

/** The single row a test expects; a missing row is a failure, not an `undefined` to read through. */
const first = <T>(rows: T[]): T => {
  assert.equal(rows.length, 1);
  return rows[0]!;
};

const balanceOf = async (db: unknown, ref: { type: 'product' | 'cash_wallet'; id: string }) => {
  const balances = await getBalances(db as never, USER_ID);
  return balances.accounts.find((account) => account.ref.type === ref.type && account.ref.id === ref.id)?.balanceCents;
};

test('a converted expense leaves one transfer and no movement behind', async () => {
  const { db, spend } = setup();
  const movement = await spend(100, { title: 'Rent' });

  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: movement.id,
    otherSide: { type: 'product', id: 'product-2' },
  });

  assert.deepEqual(await listTransactions(db, USER_ID, 'en', {}), []);
  const transfer = first(await listTransfers(db, USER_ID, {}));
  assert.equal(transfer.id, transferId);
  assert.deepEqual(transfer.from, { ...transfer.from, type: 'product', id: 'product-1' });
  assert.deepEqual(transfer.to, { ...transfer.to, type: 'product', id: 'product-2' });
  assert.equal(transfer.sentAmount, 100);
  assert.equal(transfer.receivedAmount, 100);
  assert.equal(transfer.note, 'Rent');
  // Nothing earned or spent: the money only changed accounts (D3).
  assert.equal(await balanceOf(db, { type: 'product', id: 'product-1' }), -10_000);
  assert.equal(await balanceOf(db, { type: 'product', id: 'product-2' }), 10_000);
});

test('the transfers list marks a converted transfer so Undo can be offered', async () => {
  const { db, spend } = setup();
  const movement = await spend(100);
  await convertToTransfer(db, USER_ID, { transactionId: movement.id, otherSide: { type: 'product', id: 'product-2' } });

  const recorded = await createTransfer(db, USER_ID, {
    from: { type: 'product', id: 'product-1' },
    to: { type: 'product', id: 'product-2' },
    amount: 50,
  });

  const converted = first((await listTransfers(db, USER_ID, {})).filter((row) => row.converted));
  const handmade = first((await listTransfers(db, USER_ID, {})).filter((row) => row.id === recorded.id));
  assert.equal(converted.converted, true);
  assert.equal(handmade.converted, false);
});

test('a converted income brings the money from the source the user picks', async () => {
  const { db, earn } = setup();
  const movement = await earn(250);

  await convertToTransfer(db, USER_ID, {
    transactionId: movement.id,
    otherSide: { type: 'product', id: 'product-1' },
  });

  const transfer = first(await listTransfers(db, USER_ID, {}));
  assert.equal(transfer.from.id, 'product-1');
  assert.equal(transfer.to.id, 'product-2');
  assert.equal(transfer.sentAmount, 250);
});

test('a credit card or a cash wallet can be the other side of a conversion', async () => {
  const { db, spend } = setup();
  const toCard = await spend(100);
  await convertToTransfer(db, USER_ID, { transactionId: toCard.id, otherSide: { type: 'card', id: 'card-1' } });

  const toWallet = await spend(80, { source: { type: 'product', id: 'product-2' } });
  await convertToTransfer(db, USER_ID, {
    transactionId: toWallet.id,
    otherSide: { type: 'cash_wallet', id: 'wallet-1' },
  });

  const transfers = await listTransfers(db, USER_ID, {});
  assert.deepEqual(
    transfers.map((row) => [row.from.id, row.to.id]),
    [
      ['product-2', 'wallet-1'],
      ['product-1', 'card-1'],
    ],
  );
});

test('merging an expense and the income that is its other half books one transfer', async () => {
  const { db, spend, earn } = setup();
  const out = await spend(100);
  const into = await earn(100);

  await convertToTransfer(db, USER_ID, { transactionId: out.id, counterpartTransactionId: into.id });

  assert.deepEqual(await listTransactions(db, USER_ID, 'en', {}), []);
  const transfer = first(await listTransfers(db, USER_ID, {}));
  assert.equal(transfer.from.id, 'product-1');
  assert.equal(transfer.to.id, 'product-2');
  assert.equal(transfer.sentAmount, 100);
});

test('a purchase in instalments is refused and its movement stays', async () => {
  const { db, spend } = setup();
  const movement = await spend(100, { installmentMonths: 3 });

  await assert.rejects(
    () =>
      convertToTransfer(db, USER_ID, { transactionId: movement.id, otherSide: { type: 'product', id: 'product-2' } }),
    (error: { code?: string }) => error.code === 'transaction_installment_not_convertible',
  );
  assert.equal((await listTransactions(db, USER_ID, 'en', {})).length, 1);
});

test('a movement from a recurring expense is refused and its movement stays', async () => {
  const { db, sqlite } = setup();
  sqlite.exec(`INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, created_at)
    VALUES ('recurring-1', '${USER_ID}', 'Rent', 10000, 'COP', 'product-1', 'category-1', 'monthly', '2026-10-02', '2026-11-02', 1)`);
  const movement = await createTransaction(
    db,
    USER_ID,
    {
      type: 'expense',
      amount: 100,
      source: { type: 'product', id: 'product-1' },
      categoryId: 'category-1',
      occurredAt,
    },
    { recurringExpenseId: 'recurring-1' },
  );

  await assert.rejects(
    () =>
      convertToTransfer(db, USER_ID, { transactionId: movement.id, otherSide: { type: 'product', id: 'product-2' } }),
    (error: { code?: string }) => error.code === 'transaction_recurring_not_convertible',
  );
  assert.equal((await listTransactions(db, USER_ID, 'en', {})).length, 1);
});

test('a card charge is refused and its movement stays', async () => {
  const { db, spend } = setup();
  const charge = await spend(100, { source: { type: 'card', id: 'card-1' } });

  await assert.rejects(
    () => convertToTransfer(db, USER_ID, { transactionId: charge.id, otherSide: { type: 'product', id: 'product-2' } }),
    (error: { code?: string }) => error.code === 'transaction_card_charge_not_convertible',
  );
  assert.equal((await listTransactions(db, USER_ID, 'en', {})).length, 1);
});

test('a movement that already hangs off a transfer is refused', async () => {
  const { db } = setup();
  await createTransfer(db, USER_ID, {
    from: { type: 'product', id: 'product-1' },
    to: { type: 'product', id: 'product-2' },
    amount: 100,
    fee: 5,
  });
  const fee = first((await listTransactions(db, USER_ID, 'en', {})).filter((row) => row.transferId));

  await assert.rejects(
    () => convertToTransfer(db, USER_ID, { transactionId: fee.id, otherSide: { type: 'product', id: 'product-2' } }),
    (error: { code?: string }) => error.code === 'transaction_from_transfer',
  );
});

test('merging two movements needs one expense, one income, the same amount and the same currency', async () => {
  const { db, spend, earn } = setup();
  const first = await spend(100);
  const second = await spend(100);
  await assert.rejects(
    () => convertToTransfer(db, USER_ID, { transactionId: first.id, counterpartTransactionId: second.id }),
    (error: { code?: string }) => error.code === 'transfer_conversion_types_mismatch',
  );

  const bigger = await earn(200);
  await assert.rejects(
    () => convertToTransfer(db, USER_ID, { transactionId: first.id, counterpartTransactionId: bigger.id }),
    (error: { code?: string }) => error.code === 'transfer_conversion_amount_mismatch',
  );
});

test('the other side has to be in the same currency', async () => {
  const { db, spend } = setup();
  const movement = await spend(100);

  await assert.rejects(
    () =>
      convertToTransfer(db, USER_ID, { transactionId: movement.id, otherSide: { type: 'product', id: 'product-3' } }),
    (error: { code?: string }) => error.code === 'transfer_conversion_currency_mismatch',
  );
  assert.equal((await listTransactions(db, USER_ID, 'en', {})).length, 1);
});

test('a transfer cannot start at a credit card', async () => {
  const { db, earn } = setup();
  const movement = await earn(100);

  await assert.rejects(
    () => convertToTransfer(db, USER_ID, { transactionId: movement.id, otherSide: { type: 'card', id: 'card-1' } }),
    (error: { code?: string }) => error.code === 'transfer_conversion_card_origin',
  );
});

test('undoing a conversion brings the movement back exactly and removes the transfer', async () => {
  const { db, spend } = setup();
  const movement = await spend(100, { title: 'Rent', description: 'October' });
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: movement.id,
    otherSide: { type: 'product', id: 'product-2' },
  });

  await undoTransferConversion(db, USER_ID, transferId);

  const restored = first(await listTransactions(db, USER_ID, 'en', {}));
  assert.equal(restored.id, movement.id);
  assert.equal(restored.title, 'Rent');
  assert.equal(restored.description, 'October');
  assert.equal(restored.occurredAt, occurredAt);
  assert.equal(restored.transferId, null);
  assert.deepEqual(await listTransfers(db, USER_ID, {}), []);
  assert.equal(await balanceOf(db, { type: 'product', id: 'product-1' }), -10_000);
  assert.equal(await balanceOf(db, { type: 'product', id: 'product-2' }), 0);
});

test('undoing restores the exclusion mark of the movement', async () => {
  const { db, spend } = setup();
  const movement = await spend(100, { excluded: true });
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: movement.id,
    otherSide: { type: 'product', id: 'product-2' },
  });

  await undoTransferConversion(db, USER_ID, transferId);

  const restored = first(await listTransactions(db, USER_ID, 'en', {}));
  assert.equal(restored.excluded, true);
});

test('an old snapshot without the exclusion field restores the movement as counted', async () => {
  const { db, spend, sqlite } = setup();
  const movement = await spend(100, { excluded: true });
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: movement.id,
    otherSide: { type: 'product', id: 'product-2' },
  });
  const stored = sqlite.prepare('SELECT converted_from FROM transfer WHERE id = ?').get(transferId) as {
    converted_from: string;
  };
  const snapshot = JSON.parse(stored.converted_from) as { movements: Array<Record<string, unknown>> };
  delete snapshot.movements[0]!.excluded;
  sqlite.prepare('UPDATE transfer SET converted_from = ? WHERE id = ?').run(JSON.stringify(snapshot), transferId);

  await undoTransferConversion(db, USER_ID, transferId);

  assert.equal(first(await listTransactions(db, USER_ID, 'en', {})).excluded, false);
});

test('undoing is refused for a transfer that did not come from a movement', async () => {
  const { db } = setup();
  const recorded = await createTransfer(db, USER_ID, {
    from: { type: 'product', id: 'product-1' },
    to: { type: 'product', id: 'product-2' },
    amount: 100,
  });

  await assert.rejects(
    () => undoTransferConversion(db, USER_ID, recorded.id),
    (error: { code?: string }) => error.code === 'transfer_not_converted',
  );
});

test('the same movement cannot be converted twice', async () => {
  const { db, spend } = setup();
  const movement = await spend(100);
  const input = { transactionId: movement.id, otherSide: { type: 'product', id: 'product-2' } } as const;

  await convertToTransfer(db, USER_ID, input);
  await assert.rejects(
    () => convertToTransfer(db, USER_ID, input),
    (error: { code?: string }) => error.code === 'transaction_not_found',
  );
  assert.equal((await listTransfers(db, USER_ID, {})).length, 1);
});

test('undoing keeps the statement text of a renamed movement, so it is still recognised (#131)', async () => {
  const { db, spend, sqlite } = setup();
  const movement = await spend(100, { title: 'Mercadona' });
  sqlite
    .prepare('UPDATE "transaction" SET statement_title = ? WHERE id = ?')
    .run('PAGO MOVIL EN MERCADONA 802518', movement.id);
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: movement.id,
    otherSide: { type: 'product', id: 'product-2' },
  });

  await undoTransferConversion(db, USER_ID, transferId);

  const restored = sqlite.prepare('SELECT title, statement_title FROM "transaction" WHERE id = ?').get(movement.id) as {
    title: string;
    statement_title: string | null;
  };
  assert.deepEqual({ ...restored }, { title: 'Mercadona', statement_title: 'PAGO MOVIL EN MERCADONA 802518' });
});

test('an old snapshot without the statement text still restores, with none (#131)', async () => {
  const { db, spend, sqlite } = setup();
  const movement = await spend(100, { title: 'Rent' });
  const { transferId } = await convertToTransfer(db, USER_ID, {
    transactionId: movement.id,
    otherSide: { type: 'product', id: 'product-2' },
  });
  const stored = sqlite.prepare('SELECT converted_from FROM transfer WHERE id = ?').get(transferId) as {
    converted_from: string;
  };
  const snapshot = JSON.parse(stored.converted_from) as { movements: Array<Record<string, unknown>> };
  delete snapshot.movements[0]!.statementTitle;
  sqlite.prepare('UPDATE transfer SET converted_from = ? WHERE id = ?').run(JSON.stringify(snapshot), transferId);

  await undoTransferConversion(db, USER_ID, transferId);

  const restored = sqlite.prepare('SELECT title, statement_title FROM "transaction" WHERE id = ?').get(movement.id) as {
    title: string;
    statement_title: string | null;
  };
  assert.deepEqual({ ...restored }, { title: 'Rent', statement_title: null });
});
