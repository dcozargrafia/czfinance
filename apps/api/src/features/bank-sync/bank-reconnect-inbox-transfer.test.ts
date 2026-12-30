import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertedChargeSetup, type ListedTransfer } from '../../test/converted-charge.ts';

const { deleteTransfer } = await import('../transfers/delete-transfer.ts');

// #220: a charge booked as a transfer straight from the inbox stays in that transfer when its bank is
// disconnected and connected again.

type Setup = Awaited<ReturnType<typeof convertedChargeSetup>>;
type Bank = 'account' | 'savings';

const reconnect = async (s: Setup, ...banks: Bank[]) => {
  for (const bank of banks) await s.disconnect(bank);
  for (const bank of banks) s.connect(bank);
  return s.sync();
};

const accept = async (s: Setup, path: string, body: object): Promise<string> => {
  const res = await s.send(`/bank-sync/inbox/${path}`, 'POST', body);
  assert.equal(res.status, 200);
  return res.body.transferId;
};

const bookSingle = (s: Setup) =>
  accept(s, 'accept-transfer', { rowId: s.row()!.id, otherSide: { type: 'product', id: 'savings' } });

const bookPair = async (s: Setup) => {
  s.connect('savings');
  await s.sync();
  return accept(s, 'accept-pair', { expenseRowId: s.row()!.id, incomeRowId: s.row('ref-2')!.id });
};

const undoInbox = (s: Setup, id: string) => s.send(`/bank-sync/inbox/transfer/${id}/undo`, 'POST', {});

/** Where a charge is: its state in the inbox, and the transfer that holds it. */
const place = (s: Setup, externalId = 'ref-1') => {
  const row = s.sqlite.prepare('select status, transfer_id from bank_sync_row where external_id = ?').get(externalId);
  return row ? [row.status, row.transfer_id] : null;
};

const listed = async (s: Setup) => {
  const [item] = (await s.transfers()) as (ListedTransfer & { fromInbox: boolean })[];
  return { fromInbox: item!.fromInbox, bankCharges: item!.bankCharges };
};

test('a single charge booked as a transfer comes back linked to it, and the money is there once', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookSingle(s);

  const { stored } = await reconnect(s, 'account');

  assert.equal(stored, 0, 'a charge a transfer holds is not a new movement');
  assert.deepEqual(place(s), ['accepted', id]);
  assert.deepEqual([await s.pending(), s.movements().length, (await s.transfers()).length], [0, 0, 1]);
});

test('both halves of a pair come back linked to their transfer', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookPair(s);

  assert.equal((await reconnect(s, 'account', 'savings')).stored, 0);

  assert.deepEqual(
    [place(s), place(s, 'ref-2')],
    [
      ['accepted', id],
      ['accepted', id],
    ],
  );
  assert.deepEqual([await s.pending(), s.movements().length, (await s.transfers()).length], [0, 0, 1]);
});

test('after reconnecting, Undo sends each charge back to the inbox once', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookPair(s);
  await reconnect(s, 'account', 'savings');
  assert.deepEqual(await listed(s), { fromInbox: true, bankCharges: { inbox: 2, lost: 0 } });
  assert.equal((await s.remove(id)).body.code, 'transfer_from_inbox_use_undo');

  assert.deepEqual((await undoInbox(s, id)).body, { id, restored: 2 });

  await s.sync();
  assert.deepEqual([await s.pending(), (await s.transfers()).length], [2, 0]);
  assert.deepEqual(await s.accept('ref-1'), { accepted: 1, settledIncomes: [], skipped: [] });
});

test('while the bank is out the transfer can only be deleted, and its charge waits after reconnecting', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookSingle(s);
  await s.disconnect('account');
  assert.deepEqual(await listed(s), { fromInbox: false, bankCharges: { inbox: 0, lost: 1 } });
  assert.equal((await undoInbox(s, id)).body.code, 'transfer_not_from_inbox');

  assert.deepEqual((await s.remove(id)).body, { id, deleted: true, reopenedOn: null, backInInbox: false });
  assert.equal(await s.pending(), 0);

  s.connect('account');
  assert.equal((await s.sync()).stored, 1);
  assert.deepEqual([await s.pending(), (await s.transfers()).length], [1, 0]);
});

test('with one bank of a pair out, the list says its half is lost, and reconnecting links it again', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookPair(s);
  await s.disconnect('savings');
  assert.deepEqual(await listed(s), { fromInbox: true, bankCharges: { inbox: 1, lost: 1 } });

  s.connect('savings');
  await s.sync();
  assert.deepEqual(await listed(s), { fromInbox: true, bankCharges: { inbox: 2, lost: 0 } });
  assert.equal((await undoInbox(s, id)).body.restored, 2);
});

test('undoing a pair with one bank out offers the other half when that bank comes back', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookPair(s);
  await s.disconnect('savings');
  assert.equal((await undoInbox(s, id)).body.restored, 1);
  assert.equal(await s.pending(), 1);
  s.connect('savings');
  await s.sync();
  assert.equal(await s.pending(), 2);
});

test('the leg absorbed later is remembered too', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookSingle(s);
  s.connect('savings');
  await s.sync();
  const body = { rowId: s.row('ref-2')!.id, transferId: id };
  await accept(s, 'accept-into-transfer', body);
  assert.equal((await s.send('/bank-sync/inbox/accept-into-transfer', 'POST', body)).status, 404);

  assert.equal((await reconnect(s, 'account', 'savings')).stored, 0);
  assert.deepEqual(
    [place(s), place(s, 'ref-2')],
    [
      ['accepted', id],
      ['accepted', id],
    ],
  );
  assert.deepEqual((await listed(s)).bankCharges, { inbox: 2, lost: 0 });
});

test('editing the transfer, money included, never loses its charges', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookSingle(s);
  for (const patch of [{ note: 'Rent' }, { amount: 50 }])
    assert.equal((await s.send(`/transfers/${id}`, 'PATCH', patch)).status, 200);
  await reconnect(s, 'account');
  assert.deepEqual(place(s), ['accepted', id]);
});

test('a statement with the bank id of a held charge books nothing while the bank is out', async (t) => {
  const s = await convertedChargeSetup(t);
  await bookSingle(s);
  await s.disconnect('account');
  const { importTransactions } = await import('../transactions/import-transactions.ts');
  const { rows } = await importTransactions(s.db, s.userId, 'en', {
    source: { type: 'product', id: 'account' },
    dryRun: true,
    rows: [{ type: 'expense', amount: 45.5, occurredAt: '2026-11-20', title: 'Other text', externalId: 'ref-1' }],
  });
  assert.equal(rows[0]!.duplicate, true);
});

test("another user's transfer never claims a charge", async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookSingle(s);
  const other = await s.signUp('beto@example.com');
  await s.disconnect('account');
  s.sqlite.exec(`update transfer set user_id = '${other.userId}' where id = '${id}'`);
  s.connect('account');
  assert.equal((await s.sync()).stored, 1);
  assert.deepEqual(place(s), ['pending', null]);
});

test('a sync that links the charge in the middle of a delete still leaves it waiting', async (t) => {
  const s = await convertedChargeSetup(t);
  const id = await bookSingle(s);
  await s.disconnect('account');
  s.connect('account');
  // The sync lands after the delete looked for inbox rows, and before its batch runs.
  const batch = s.db.batch.bind(s.db);
  t.mock.method(s.db, 'batch', async (statements: Parameters<typeof batch>[0]) => {
    await s.sync();
    assert.deepEqual(place(s), ['accepted', id]);
    return batch(statements);
  });
  assert.equal((await deleteTransfer(s.db, s.userId, id)).backInInbox, true);
  t.mock.restoreAll();
  assert.deepEqual(place(s), ['pending', null]);
});
