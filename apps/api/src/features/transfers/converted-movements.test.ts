import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableColumns } from 'drizzle-orm';
import '../../test/ts-imports.ts';

const { transaction } = await import('../transactions/transaction.schema.ts');
const { convertedMovement, restoredRows } = await import('./converted-movements.ts');

/**
 * The columns a snapshot never carries, each with its reason: the owner comes from the session on
 * undo, and a movement that hangs off a transfer is refused before it can be converted.
 */
const NOT_SNAPSHOTTED = new Set(['userId', 'transferId']);

test('the snapshot keeps every column of a movement, so Undo never loses one', () => {
  const columns = Object.keys(getTableColumns(transaction)).filter((column) => !NOT_SNAPSHOTTED.has(column));
  const snapshotted = Object.keys(convertedMovement.shape);
  assert.deepEqual(
    columns.filter((column) => !snapshotted.includes(column)),
    [],
    'a new transaction column must be added to converted-movements.ts (or to NOT_SNAPSHOTTED, with its reason)',
  );

  const movement = convertedMovement.parse({
    id: 'tx-1',
    type: 'expense',
    amountCents: 100,
    currency: 'EUR',
    productId: 'product-1',
    cashWalletId: null,
    cardId: null,
    primaryAmountCents: null,
    categoryId: 'category-1',
    counterpartyId: null,
    recurringExpenseId: null,
    title: null,
    description: null,
    installmentMonths: null,
    occurredAt: 1,
    externalId: null,
    createdAt: 1,
  });
  const restored = Object.keys(restoredRows({ movements: [movement] }, 'user-1')[0]!);
  assert.deepEqual(
    columns.filter((column) => !restored.includes(column)),
    [],
    'restoredRows must write back every snapshotted column',
  );
});
