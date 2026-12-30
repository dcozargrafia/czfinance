import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertedChargeSetup } from '../../test/converted-charge.ts';

const { deleteTransfer } = await import('../transfers/delete-transfer.ts');

// #211: deleting a transfer made from bank movements never loses the bank's charges.

test('the charge of a deleted transfer waits in the inbox, and can be accepted again', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  assert.deepEqual((await s.transfers())[0]!.bankCharges, { inbox: 1, lost: 0 });

  const { status, body } = await s.remove(id);

  assert.deepEqual([status, body], [200, { id, deleted: true, reopenedOn: null, backInInbox: true }]);
  await s.sync();
  assert.equal(await s.pending(), 1);
  assert.deepEqual(await s.accept('ref-1'), { accepted: 1, settledIncomes: [], skipped: [] });
  assert.equal(s.movements().length, 1);
});

test('the two charges of a merged transfer both come back', async (t) => {
  const s = await convertedChargeSetup(t);
  s.connect('savings');
  await s.sync();
  await s.accept('ref-1', 'ref-2');
  const id = await s.convert(true);
  assert.deepEqual((await s.transfers())[0]!.bankCharges, { inbox: 2, lost: 0 });

  assert.equal((await s.remove(id)).body.backInInbox, true);
  assert.equal(await s.pending(), 2);
});

test('with one of the two banks disconnected, only the other charge comes back', async (t) => {
  const s = await convertedChargeSetup(t);
  s.connect('savings');
  await s.sync();
  await s.accept('ref-1', 'ref-2');
  const id = await s.convert(true);
  await s.disconnect('savings');
  assert.deepEqual((await s.transfers())[0]!.bankCharges, { inbox: 1, lost: 1 });

  await s.remove(id);
  assert.equal(await s.pending(), 1);
});

test('with its bank disconnected the transfer goes, and the list said the charge would not come back', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  await s.disconnect('account');
  assert.deepEqual((await s.transfers())[0]!.bankCharges, { inbox: 0, lost: 1 });

  const { status, body } = await s.remove(id);
  assert.deepEqual([status, body.backInInbox, await s.pending()], [200, false, 0]);
});

test('a charge sent back and dismissed stays out on every later sync', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  await s.remove(await s.convert());
  assert.equal(await s.pending(), 1);
  await s.dismiss('ref-1');
  await s.sync();
  assert.equal(await s.pending(), 0);
});

test('a transfer from a movement written by hand says nothing about a bank and leaves the inbox alone', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.dismiss('ref-1');
  const { body: category } = await s.send('/categories', 'POST', { name: 'Food', kind: 'expense' });
  const { body: movement } = await s.send('/transactions', 'POST', {
    type: 'expense',
    amount: 45.5,
    source: { type: 'product', id: 'account' },
    categoryId: category.id,
  });
  const { body } = await s.send('/transfers/convert', 'POST', {
    transactionId: movement.id,
    otherSide: { type: 'product', id: 'savings' },
  });
  assert.deepEqual((await s.transfers())[0]!.bankCharges, { inbox: 0, lost: 0 });
  assert.equal((await s.remove(body.transferId)).body.backInInbox, false);
  assert.equal(s.row()!.status, 'dismissed');
});

test('a charge that another transfer also holds comes back only when the last one goes', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const first = await s.convert();
  // What a reconnect left before #191: the same charge accepted again and converted again.
  s.sqlite.exec(`insert into transfer (id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, converted_from, sent_at, received_at, created_at)
    select 'twin', user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, converted_from, sent_at, received_at, created_at from transfer`);
  assert.deepEqual(
    (await s.transfers()).map((item) => item.bankCharges),
    [
      { inbox: 0, lost: 0 },
      { inbox: 0, lost: 0 },
    ],
  );

  assert.equal((await s.remove(first)).body.backInInbox, false);
  assert.equal(await s.pending(), 0);
  assert.equal((await s.remove('twin')).body.backInInbox, true);
  assert.equal(await s.pending(), 1);
});

test('the due date it settled waits again in the same delete', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  s.sqlite.exec(`
    insert into recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency,
      starts_on, next_due_on, created_at)
    values ('plan', '${s.userId}', 'Save', 4550, 'EUR', 'account', 'savings', 'monthly', '2026-01-20', '2026-12-20', 1);
    update transfer set recurring_transfer_id = 'plan', paid_due_on = '2026-11-20';`);

  const { body } = await s.remove(id);
  assert.deepEqual([body.reopenedOn, body.backInInbox, await s.pending()], ['2026-11-20', true, 1]);
});

test('two deletes at once send the charge back once', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  await Promise.allSettled([deleteTransfer(s.db, s.userId, id), deleteTransfer(s.db, s.userId, id)]);
  assert.equal(await s.pending(), 1);
});

test('another user can neither delete the transfer nor send its charge back', async (t) => {
  const s = await convertedChargeSetup(t);
  await s.accept('ref-1');
  const id = await s.convert();
  const other = await s.signUp('beto@example.com');
  await assert.rejects(deleteTransfer(s.db, other.userId, id), { code: 'transfer_not_found' });
  assert.equal(s.row()!.status, 'accepted');
});
