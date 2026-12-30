import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transferWorld } from '../../test/transfer-world.ts';

// #244: the payment of a card is a transfer. #242: whatever settles a recurring transfer settles it once.

type World = Awaited<ReturnType<typeof transferWorld>>;
const DAY = '2026-11-10';
const row = (type: string, amount: number, title: string) => ({ type, amount, occurredAt: DAY, title });
const idOf = (s: World, title: string) => s.movements().find((movement) => movement.title === title)!.id;

async function bothMovements() {
  const s = await transferWorld();
  await s.spendOnCard(200);
  await s.run([row('expense', 200, 'RECIBO')]);
  await s.run([row('income', 200, 'PAGO RECIBIDO')], s.VISA);
  return s;
}

test('an account expense and the card income it paid merge into one card payment', async () => {
  const s = await bothMovements();
  const before = await s.money();
  const { transferId } = await s.convert({
    transactionId: idOf(s, 'PAGO RECIBIDO'),
    counterpartTransactionId: idOf(s, 'RECIBO'),
  });
  assert.deepEqual(await s.money(), before);
  assert.deepEqual(before, { account: -20_000, savings: 0, debt: 0 });
  assert.deepEqual(
    s.movements().map(({ title }) => title),
    ['PURCHASE'],
  );
  await s.undo(transferId);
  assert.equal(s.movements().length, 3);
  assert.deepEqual(await s.money(), before);
});

test('the card income alone becomes a payment from the account the user picks', async () => {
  const s = await transferWorld();
  await s.spendOnCard(200);
  await s.run([row('income', 200, 'PAGO RECIBIDO')], s.VISA);
  await s.convert({ transactionId: idOf(s, 'PAGO RECIBIDO'), otherSide: s.ACCOUNT });
  assert.deepEqual(await s.money(), { account: -20_000, savings: 0, debt: 0 });
});

test('a purchase on a card is still refused, and the code says so', async () => {
  const s = await bothMovements();
  const refused = await s.call('/transfers/convert', { transactionId: idOf(s, 'PURCHASE'), otherSide: s.ACCOUNT });
  assert.equal(refused.body.code, 'transaction_card_charge_not_convertible');
});

test('a foreign payment books its FX difference as if the card income had never been there (D7)', async () => {
  const s = await transferWorld();
  await s.spendOnCard(100, 'USD', 150);
  await s.run([row('expense', 160, 'RECIBO USD')]);
  s.sqlite.exec(`
    insert into category (id, user_id, name, kind, created_at) values ('back', '${s.userId}', 'Back', 'income', 1);
    insert into "transaction" (id, user_id, type, amount_cents, currency, primary_amount_cents, card_id, category_id, title, occurred_at, created_at)
      values ('usd', '${s.userId}', 'income', 10000, 'USD', 15500, 'visa', 'back', 'PAYMENT USD', ${Date.parse(`${DAY}T15:00:00Z`)}, 1);
  `);
  const { transferId } = await s.convert({
    transactionId: idOf(s, 'RECIBO USD'),
    counterpartTransactionId: idOf(s, 'PAYMENT USD'),
  });
  assert.deepEqual([s.transfers()[0]!.sent, s.transfers()[0]!.received], [15_000, 10_000]);
  assert.deepEqual(
    s
      .movements()
      .filter(({ title }) => !title)
      .map(({ type, cents }) => [type, cents]),
    [['expense', 1000]],
    '160 paid for a debt that cost 150',
  );
  assert.deepEqual(await s.money(), { account: -16_000, savings: 0, debt: 0 });
  await s.undo(transferId);
  assert.deepEqual(
    s
      .movements()
      .map(({ title }) => title)
      .sort(),
    ['PAYMENT USD', 'PURCHASE', 'RECIBO USD'],
  );

  const alone = await s.call('/transfers/convert', { transactionId: idOf(s, 'PAYMENT USD'), otherSide: s.ACCOUNT });
  assert.equal(alone.body.code, 'transfer_conversion_currency_mismatch');
});

async function withRecurring() {
  const s = await transferWorld();
  await s.ok('/recurring-transfers', {
    name: 'Ahorro',
    amountCents: 20_000,
    currency: 'EUR',
    from: s.ACCOUNT,
    to: s.SAVINGS,
    frequency: 'monthly',
    startsOn: DAY,
  });
  const dueOn = () => Object.values(s.sqlite.prepare('select next_due_on from recurring_transfer').get()!)[0];
  return { ...s, dueOn };
}
const SETTLED = { name: 'Ahorro', dueOn: DAY, nextDueOn: '2026-12-10' };

test('converting the movement a recurring transfer waited for settles it, and undoing reopens it', async () => {
  const s = await withRecurring();
  await s.run([row('expense', 200, 'A SAVINGS')]);
  const { transferId, settledRecurring } = await s.convert({
    transactionId: idOf(s, 'A SAVINGS'),
    otherSide: s.SAVINGS,
  });
  assert.deepEqual(settledRecurring, SETTLED);
  assert.equal(s.dueOn(), '2026-12-10');
  await s.undo(transferId);
  assert.equal(s.dueOn(), DAY);
});

test('recording by hand the transfer a recurring one waited for settles it, and deleting reopens it', async () => {
  const s = await withRecurring();
  const { id, settledRecurring } = await s.transfer({ to: s.SAVINGS });
  assert.deepEqual(settledRecurring, SETTLED);
  await s.ok(`/transfers/${id}`, undefined, 'DELETE');
  assert.equal(s.dueOn(), DAY);
  assert.equal((await s.transfer({ to: s.SAVINGS, amount: 50 })).settledRecurring, null);
  assert.equal(s.dueOn(), DAY);
});

test('merging a card payment keeps the day it reached the card, so no balance changes', async () => {
  const s = await transferWorld();
  await s.spendOnCard(200);
  await s.run([row('expense', 200, 'RECIBO')]);
  s.adjustCard('2026-11-11T17:00:00Z', 20_000);
  await s.run([{ ...row('income', 200, 'PAGO RECIBIDO'), occurredAt: '2026-11-12' }], s.VISA);
  const before = await s.money();
  await s.convert({ transactionId: idOf(s, 'RECIBO'), counterpartTransactionId: idOf(s, 'PAGO RECIBIDO') });
  assert.deepEqual(await s.money(), before);
  assert.equal(before.debt, 0);
});
