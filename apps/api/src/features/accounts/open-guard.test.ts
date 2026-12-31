import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeOf, OTHER, openLedger, PRODUCT, USER_ID, WALLET } from '../closing/closing.fixture.ts';

const { closeSource } = await import('../closing/close-source.ts');
const { createTransfer } = await import('../transfers/create-transfer.ts');
const { openSourcesGuard } = await import('./open-guard.ts');

/** An account with a movement and a transfer on it, back at zero, and the same on the ones that stay open. */
async function ledger() {
  const { db, movement } = openLedger();
  movement('product_id', 'product-1', 'income', 1_000);
  const onProduct = movement('product_id', 'product-1', 'expense', 2_000);
  const elsewhere = movement('product_id', 'product-2', 'income', 5_000);
  const fromProduct = await createTransfer(db, USER_ID, { from: OTHER, to: PRODUCT, amount: 10 });
  const between = await createTransfer(db, USER_ID, { from: OTHER, to: WALLET, amount: 10 });
  const refused = (touched: Parameters<typeof openSourcesGuard>[2]) =>
    codeOf(db.batch([openSourcesGuard(db, USER_ID, touched)]));
  return { db, onProduct, elsewhere, onClosed: fromProduct.id, between: between.id, refused };
}

test('sources, movements and transfers together fit in one D1 query, and each one is still checked', async () => {
  const { db, onProduct, elsewhere, onClosed, between, refused } = await ledger();
  const open = { sources: [OTHER, WALLET], transactionIds: [elsewhere], transferIds: [between] };
  const all = { sources: [PRODUCT], transactionIds: [onProduct], transferIds: [onClosed] };
  assert.equal(await refused(all), null);
  await closeSource(db, USER_ID, PRODUCT);

  assert.equal(await refused(open), null);
  assert.equal(await refused({ ...open, sources: [OTHER, PRODUCT] }), 'source_closed');
  assert.equal(await refused({ ...open, transactionIds: [elsewhere, onProduct] }), 'source_closed');
  assert.equal(await refused({ ...open, transferIds: [between, onClosed] }), 'source_closed');
});
