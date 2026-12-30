import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seedConsent, seedProduct, seedSyncRow } from '../../test/bank-sync-provider.ts';
import { transferWorld } from '../../test/transfer-world.ts';
import type { InboxView } from './get-inbox.ts';

// #242: the bank's charges of a transfer already recorded join it; they are never a second one.

type World = Awaited<ReturnType<typeof transferWorld>>;
type RowSeed = Partial<Parameters<typeof seedSyncRow>[2]>;

const DAY = '2026-11-10';
const out = (s: World, over: RowSeed = {}) =>
  seedSyncRow(s.sqlite, s.userId, {
    id: 'out',
    linkId: 'link',
    externalId: 'ref-out',
    amountCents: 20_000,
    bookedOn: DAY,
    title: 'TRANSFERENCIA EMITIDA',
    ...over,
  });
const into = (s: World, over: RowSeed = {}) =>
  seedSyncRow(s.sqlite, s.userId, {
    id: 'in',
    linkId: 'link-2',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 20_000,
    bookedOn: DAY,
    title: 'TRANSFERENCIA RECIBIDA',
    ...over,
  });
const inbox = async (s: World) => {
  const view = await s.ok<InboxView>('/bank-sync/inbox');
  return { ...view, rows: new Map(view.groups.flatMap((group) => group.rows.map((row) => [row.id, row] as const))) };
};
const accept = (s: World, picks: Record<string, string>) =>
  s.ok<{ accepted: number; skipped: unknown[] }>('/bank-sync/inbox/accept', {
    rowIds: Object.keys(picks),
    transfers: picks,
  });
const statuses = (s: World) =>
  s.sqlite
    .prepare('select id, status, transfer_id is not null as linked from bank_sync_row order by id')
    .all()
    .map((row) => Object.values(row));
const listed = async (s: World) =>
  (await s.ok<{ items: { fromInbox: boolean; bankCharges: { inbox: number; lost: number } }[] }>('/transfers/page'))
    .items[0]!;

test('a pair that is a recorded transfer says so, and accepting it books nothing', async () => {
  const s = await transferWorld();
  const { id } = await s.transfer({ to: s.SAVINGS });
  const before = await s.money();
  out(s);
  into(s);
  const { pairs } = await inbox(s);
  assert.deepEqual(pairs[0]!.recorded, {
    on: DAY,
    from: 'account',
    to: 'savings',
    picks: { out: `leg:${id}:from`, in: `leg:${id}:to` },
  });

  assert.deepEqual(await accept(s, pairs[0]!.recorded!.picks), { accepted: 2, settledIncomes: [], skipped: [] });
  assert.deepEqual(await s.money(), before);
  assert.equal(s.transfers().length, 1);
  assert.equal(s.movements().length, 0);
  assert.deepEqual(statuses(s), [
    ['in', 'accepted', 1],
    ['out', 'accepted', 1],
  ]);
  assert.deepEqual(JSON.parse(String(s.transfers()[0]!.ids)).sort(), ['ref-in', 'ref-out']);
  assert.doesNotMatch(String(s.transfers()[0]!.lines), /ref-/, 'the bank ids live in one place');
});

test('a pair that is another transfer is still booked as one', async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.SAVINGS });
  out(s);
  into(s);
  await s.ok('/bank-sync/inbox/accept-pair', { expenseRowId: 'out', incomeRowId: 'in' });
  assert.equal(s.transfers().length, 2);

  // And a second real pair of the same day and text is not read as the first one.
  out(s, { id: 'out-2', externalId: 'ref-out-2' });
  into(s, { id: 'in-2', externalId: 'ref-in-2' });
  assert.equal((await inbox(s)).rows.get('out-2')!.duplicate, false);
  await s.ok('/bank-sync/inbox/accept-pair', { expenseRowId: 'out-2', incomeRowId: 'in-2' });
  assert.equal(s.transfers().length, 3);
});

test('a row alone is a recorded transfer: no pair is suggested over it', async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.VISA });
  out(s);
  into(s);
  const { pairs, rows } = await inbox(s);
  assert.deepEqual(pairs, []);
  assert.equal(rows.get('out')!.pairRowId, null);
  const [match] = rows.get('out')!.transfers;
  assert.equal(match!.suggested, true);
  await accept(s, { out: match!.key });
  assert.deepEqual(statuses(s), [
    ['in', 'pending', 0],
    ['out', 'accepted', 1],
  ]);
});

test('deleting a transfer recorded by hand sends the charges that joined it back to the inbox', async () => {
  const s = await transferWorld();
  const { id } = await s.transfer({ to: s.SAVINGS, fee: 1 });
  out(s);
  await accept(s, { out: `leg:${id}:from` });
  assert.deepEqual(await listed(s).then(({ fromInbox, bankCharges }) => ({ fromInbox, bankCharges })), {
    fromInbox: false,
    bankCharges: { inbox: 1, lost: 0 },
  });
  assert.equal((await s.call(`/bank-sync/inbox/transfer/${id}/undo`, {})).body.code, 'transfer_not_from_inbox');
  assert.equal((await s.ok(`/transfers/${id}`, undefined, 'DELETE')).backInInbox, true);
  assert.deepEqual(statuses(s), [['out', 'pending', 0]]);
  assert.equal(s.movements().length, 0, 'its fee goes with it');
});

test('undoing a conversion sends back the charge that joined it later', async () => {
  const s = await transferWorld();
  await s.run([{ type: 'expense', amount: 200, occurredAt: DAY, title: 'A SAVINGS' }]);
  const { transferId } = await s.convert({ transactionId: s.movements()[0]!.id, otherSide: s.SAVINGS });
  into(s);
  await accept(s, { in: `leg:${transferId}:to` });
  await s.undo(transferId);
  assert.deepEqual(statuses(s), [['in', 'pending', 0]]);
  assert.equal(s.movements().length, 1);
});

test('a transfer booked from the inbox knows its lines, so the CSV of that account finds a duplicate', async () => {
  const s = await transferWorld();
  out(s);
  into(s);
  await s.ok('/bank-sync/inbox/accept-pair', { expenseRowId: 'out', incomeRowId: 'in' });
  assert.equal((await listed(s)).fromInbox, true);
  const row = { type: 'expense', amount: 200, occurredAt: DAY, title: 'TRANSFERENCIA EMITIDA' };
  assert.equal((await s.preview([row])).rows[0]!.duplicate, true);

  const single = await transferWorld();
  out(single);
  await single.ok('/bank-sync/inbox/accept-transfer', { rowId: 'out', otherSide: single.SAVINGS });
  assert.equal((await single.preview([row])).rows[0]!.duplicate, true);
  // The other leg, in a later sync, still completes it, and then no other charge does.
  into(single);
  const { absorbedInto } = (await inbox(single)).rows.get('in')!;
  await single.ok('/bank-sync/inbox/accept-into-transfer', { rowId: 'in', transferId: absorbedInto!.transferId });
  into(single, { id: 'in-2', externalId: 'ref-in-2' });
  assert.equal((await inbox(single)).rows.get('in-2')!.absorbedInto, null);
});

test('a card payment whose income is already on the card is joined from the inbox', async () => {
  const s = await transferWorld();
  await s.run([{ type: 'income', amount: 200, occurredAt: DAY, title: 'PAGO RECIBIDO' }], s.VISA);
  out(s);
  const [match] = (await inbox(s)).rows.get('out')!.transfers;
  assert.deepEqual([match!.kind, match!.suggested], ['payment', false]);
  assert.deepEqual(await accept(s, { out: match!.key }), { accepted: 1, settledIncomes: [], skipped: [] });
  assert.deepEqual(await s.money(), { account: -20_000, savings: 0, debt: -20_000 });
  assert.equal(s.movements().length, 0);
  await s.undo(s.transfers()[0]!.id);
  assert.equal(s.movements().length, 2);
});

test('an account edited away takes its line with it; an amount or a date keeps it', async () => {
  const s = await transferWorld();
  const { id } = await s.transfer({ to: s.VISA });
  const row = { type: 'expense', amount: 200, occurredAt: DAY, title: 'RECIBO' };
  await s.join([row]);
  await s.ok(`/transfers/${id}`, { amount: 210, sentAt: '2026-11-12T15:00:00.000Z' }, 'PATCH');
  assert.equal((await s.preview([row])).rows[0]!.duplicate, true);
  await s.ok(`/transfers/${id}`, { from: s.SAVINGS }, 'PATCH');
  assert.equal((await s.preview([row])).rows[0]!.duplicate, false);
});

test('an inbox of five accounts, read and accepted whole, stays inside the 50 queries of D1', async () => {
  const s = await transferWorld();
  for (const index of [3, 4, 5]) {
    seedProduct(s.sqlite, s.userId, `product-${index}`);
    seedConsent(s.sqlite, s.userId, { id: `connection-${index}` }, [
      { hash: `hash-${index}`, uid: `link-${index}`, productId: `product-${index}` },
    ]);
    await s.transfer({ from: { type: 'product', id: `product-${index}` }, to: s.SAVINGS, amount: index });
    out(s, { id: `out-${index}`, linkId: `link-${index}`, externalId: `ref-${index}`, amountCents: index * 100 });
  }
  await s.transfer({ to: s.SAVINGS });
  out(s);
  into(s);
  // The first visit also creates the two system categories, once in the user's life.
  await inbox(s);
  const read = await s.counted(() => inbox(s));
  assert.ok(read.queries < 50, `the inbox took ${read.queries}`);
  // Every account with a transfer picked is the dearest accept: each one is checked before the first is booked.
  const picks = Object.fromEntries([...read.result.rows].map(([id, row]) => [id, row.transfers[0]!.key]));
  const accepted = await s.counted(() => accept(s, picks));
  assert.equal(accepted.result.accepted, 5);
  assert.ok(accepted.queries < 50, `the accept took ${accepted.queries}`);
});

test('a row completes a transfer only on the account it is a side of, near its day, and while the side is free', async () => {
  const s = await transferWorld();
  const payment = await s.transfer({ to: s.VISA });
  out(s);
  await accept(s, { out: `leg:${payment.id}:from` });
  into(s, { title: 'SALARY' });
  assert.equal((await inbox(s)).rows.get('in')!.absorbedInto, null, 'the money went to the card, not to savings');
  const refused = await s.call('/bank-sync/inbox/accept-into-transfer', { rowId: 'in', transferId: payment.id });
  assert.equal(refused.body.code, 'bank_sync_row_transfer_mismatch');

  const later = await transferWorld();
  out(later);
  await later.ok('/bank-sync/inbox/accept-transfer', { rowId: 'out', otherSide: later.SAVINGS });
  into(later, { bookedOn: '2027-03-20' });
  assert.equal((await inbox(later)).rows.get('in')!.absorbedInto, null, 'four months later is another one');

  // The movement a conversion replaced came from the bank, so that side has its line.
  const converted = await transferWorld();
  await converted.run([{ type: 'expense', amount: 200, occurredAt: DAY, title: 'A SAVINGS' }]);
  const { transferId } = await converted.convert({
    transactionId: converted.movements()[0]!.id,
    otherSide: converted.SAVINGS,
  });
  into(converted);
  await accept(converted, { in: `leg:${transferId}:to` });
  out(converted, { title: 'RENT' });
  assert.equal((await inbox(converted)).rows.get('out')!.absorbedInto, null);
});
