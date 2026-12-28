import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { seedProduct, seedSettings } from '../../test/bank-sync-provider.ts';

const { createRecurringTransfer } = await import('./create-recurring-transfer.ts');
const { updateRecurringTransfer, updateRecurringTransferInput } = await import('./update-recurring-transfer.ts');
const { confirmRecurringTransfer, skipRecurringTransfer } = await import('./confirm-recurring-transfer.ts');
const { listRecurringTransfers } = await import('./list-recurring-transfers.ts');
const { deleteTransfer } = await import('../transfers/delete-transfer.ts');
const { listTransfers } = await import('../transfers/list-transfers.ts');

const DUE = '2026-11-10';
const NEXT = '2026-12-10';
const product = (id: string) => ({ type: 'product' as const, id });

async function setup() {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId);
  for (const id of ['account', 'savings', 'other']) seedProduct(app.sqlite, userId, id);
  for (const id of ['usd-1', 'usd-2']) seedProduct(app.sqlite, userId, id, 'USD');
  const { id } = await createRecurringTransfer(app.db, userId, {
    name: 'Savings',
    amountCents: 5000,
    currency: 'EUR',
    from: product('account'),
    to: product('savings'),
    frequency: 'monthly',
    startsOn: DUE,
  });
  const edit = (patch: Parameters<typeof updateRecurringTransfer>[3]) =>
    updateRecurringTransfer(app.db, userId, id, patch);
  const confirm = async () => (await confirmRecurringTransfer(app.db, userId, { id })).transferId;
  const item = async () => (await listRecurringTransfers(app.db, userId))[0]!;
  return { ...app, userId, cookie, id, edit, confirm, item };
}

test('an edit changes what comes next and leaves the booked transfer linked as it was', async () => {
  const s = await setup();
  await s.confirm();
  const [before] = await listTransfers(s.db, s.userId, {});
  await s.edit({ name: 'Trip', amountCents: 7500, to: product('other') });
  assert.deepEqual((await listTransfers(s.db, s.userId, {}))[0], before);
  assert.equal(before!.recurringTransferId, s.id);
  const item = await s.item();
  assert.deepEqual([item.name, item.amount, item.to.id, item.nextDueOn], ['Trip', 75, 'other', NEXT]);
});

test('the sides follow the rules of a new one', async () => {
  const s = await setup();
  await assert.rejects(s.edit({ to: product('account') }), { code: 'same_source' });
  await assert.rejects(s.edit({ to: product('usd-1') }), { code: 'invalid_input' });
  await assert.rejects(s.edit({ from: product('usd-1'), to: product('usd-2') }), { code: 'amount_required' });
  await s.edit({ from: product('usd-1'), to: product('usd-2'), amountCents: 100 });
  assert.equal((await s.item()).currency, 'USD');
  assert.equal(updateRecurringTransferInput.safeParse({ from: { type: 'card', id: 'visa' } }).success, false);
});

test('a moved date can be undone to the payment before it, and never repeats one', async () => {
  const s = await setup();
  const booked = await s.confirm();
  await assert.rejects(s.edit({ nextDueOn: DUE }), { code: 'recurring_date_settled' });
  await s.edit({ nextDueOn: '2026-12-15' });
  assert.equal((await deleteTransfer(s.db, s.userId, booked)).reopenedOn, DUE);
  await s.confirm();
  assert.equal((await s.item()).nextDueOn, '2026-12-15');
});

test('another device skipped first: a new date is refused, a new price goes in', async () => {
  const s = await setup();
  await skipRecurringTransfer(s.db, s.userId, { id: s.id });
  await assert.rejects(s.edit({ frequency: 'weekly', expectedDueOn: DUE }), { code: 'recurring_changed' });
  await s.edit({ amountCents: 1, expectedDueOn: DUE });
  assert.deepEqual([(await s.item()).amount, (await s.item()).undoableSkip], [0.01, DUE]);
});

test('an earlier date is announced again', async () => {
  const s = await setup();
  s.sqlite.exec(`update recurring_transfer set notified_on = '${DUE}', push_notified_on = '${DUE}'`);
  await s.edit({ nextDueOn: '2026-11-08' });
  assert.deepEqual(
    Object.values(s.sqlite.prepare('select notified_on, push_notified_on from recurring_transfer').get()!),
    [null, null],
  );
});

test('the route patches by id', async () => {
  const s = await setup();
  const response = await s.request(`/api/recurring-transfers/${s.id}`, {
    method: 'PATCH',
    headers: { cookie: s.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ amountCents: 900 }),
  });
  assert.equal(response.status, 200);
  assert.equal((await s.item()).amount, 9);
});
