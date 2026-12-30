import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seedSyncRow } from '../../test/bank-sync-provider.ts';
import { convertedChargeSetup } from '../../test/converted-charge.ts';

const { undoTransferConversion } = await import('../transfers/undo-transfer-conversion.ts');

// #191: a charge that is already inside a converted transfer is not offered, booked or restored twice.

type Setup = Awaited<ReturnType<typeof convertedChargeSetup>>;

const reconnect = async (s: Setup) => {
  await s.disconnect('account');
  s.connect('account');
  return s.sync();
};

/** What a reconnect left before this fix: the charge of the transfer waits in the inbox again. */
const offerAgain = async (s: Setup) => {
  await s.disconnect('account');
  s.connect('account');
  return seedSyncRow(s.sqlite, s.userId, { linkId: 'uid-account', externalId: 'ref-1' });
};

/** And then the user accepted it: the same charge in a movement and in the transfer. */
const acceptedTwice = async (s: Setup) => {
  await offerAgain(s);
  s.sqlite.exec(`
    insert into category (id, user_id, name, kind, created_at) values ('later', '${s.userId}', 'Later', 'expense', 1);
    insert into "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, external_id, occurred_at)
      values ('again', '${s.userId}', 'expense', 4550, 'EUR', 'account', 'later', 'ref-1', 1);
    update bank_sync_row set status = 'accepted', transaction_id = 'again' where external_id = 'ref-1';`);
};

test('reconnecting the bank does not offer again a charge that a transfer holds', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();

  const { stored } = await reconnect(s);

  assert.equal(stored, 0, 'a charge already recorded is not a new movement');
  assert.equal(await s.pending(), 0);
  assert.equal((await s.undo(id)).status, 200);
  assert.deepEqual([s.movements().length, s.row()!.transaction_id], [1, s.movement().id]);
});

test('a charge nothing holds is still offered after reconnecting, and still counts as new', async (t) => {
  const s = await convertedChargeSetup(t);
  assert.equal((await reconnect(s)).stored, 1);
  assert.equal(await s.pending(), 1);
});

test('after reconnecting, deleting the transfer sends its charge back to the inbox', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  await reconnect(s);
  assert.deepEqual((await s.transfers())[0]!.bankCharges, { inbox: 1, lost: 0 });

  assert.equal((await s.remove(id)).body.backInInbox, true);
  assert.equal(await s.pending(), 1);
});

test("another user's transfer never hides a charge", async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  const other = await s.signUp('beto@example.com');
  await s.disconnect('account');
  s.sqlite.exec(`update transfer set user_id = '${other.userId}' where id = '${id}'`);
  s.connect('account');
  assert.equal((await s.sync()).stored, 1);
  assert.equal(await s.pending(), 1);
});

test('a charge already waiting when a transfer holds it shows as recorded, and accepting it books nothing', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  const rowId = await offerAgain(s);
  assert.equal((await s.inbox()).groups[0]!.rows[0]!.duplicate, true);
  const asTransfer = await s.send('/bank-sync/inbox/accept-transfer', 'POST', {
    rowId,
    otherSide: { type: 'product', id: 'savings' },
  });
  assert.deepEqual([asTransfer.status, asTransfer.body.code], [409, 'bank_sync_row_duplicate']);

  assert.deepEqual(await s.accept('ref-1'), { accepted: 0, settledIncomes: [], skipped: [] });
  assert.deepEqual([await s.pending(), s.movements().length], [0, 0]);
  await s.remove(id);
  assert.equal(await s.pending(), 1);
});

test('Undo keeps the movement accepted since, and the charge ends in the ledger once', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  await acceptedTwice(s);

  const { status, body } = await s.undo(id);

  assert.deepEqual([status, body], [200, { id, restored: 0, alreadyRecorded: 1, fallbackCategories: [] }]);
  assert.deepEqual(
    s.movements().map((movement) => movement.id),
    ['again'],
  );
  assert.deepEqual([(await s.transfers()).length, s.row()!.transaction_id], [0, 'again']);
});

test('Undo of a merged transfer restores the half that is not recorded, and only that one', async (t) => {
  const s = await convertedChargeSetup(t);
  s.connect('savings');
  await s.sync();
  await s.accept('ref-1', 'ref-2');
  const income = s.movement('ref-2').id;
  const id = await s.convert(true);
  await acceptedTwice(s);

  const { body } = await s.undo(id);

  assert.deepEqual([body.restored, body.alreadyRecorded], [1, 1]);
  assert.deepEqual(
    s.movements().map((movement) => movement.id),
    ['again', income],
  );
  assert.equal(s.row('ref-2')!.transaction_id, income);
});

test('deleting the transfer leaves alone the charge accepted since', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  await acceptedTwice(s);
  assert.deepEqual((await s.transfers())[0]!.bankCharges, { inbox: 0, lost: 0 });

  assert.equal((await s.remove(id)).body.backInInbox, false);
  assert.deepEqual([await s.pending(), s.movements().length], [0, 1]);
});

test('Undo does not restore a movement that a second transfer also holds', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const first = await s.convert();
  await acceptedTwice(s);
  const second = await s.convert();

  assert.deepEqual((await s.undo(first)).body.restored, 0);
  assert.equal(s.movements().length, 0);
  assert.deepEqual((await s.undo(second)).body.restored, 1);
  assert.equal(s.movements().length, 1);
});

test('two undos at once restore the movement once, and the second finds no transfer', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  const results = await Promise.allSettled([
    undoTransferConversion(s.db, s.userId, id),
    undoTransferConversion(s.db, s.userId, id),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
  const refused = results.find((result) => result.status === 'rejected')!;
  assert.equal(refused.reason.code, 'transfer_not_found');
  assert.equal(s.movements().length, 1);
});
