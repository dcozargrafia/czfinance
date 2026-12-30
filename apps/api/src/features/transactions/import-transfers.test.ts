import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transferWorld } from '../../test/transfer-world.ts';

// #242: a transfer already recorded and its bank charge are one movement of money.
// #244: the payment a card's statement brings is a transfer, never an income.

const DAY = '2026-11-10';
const RECEIPT = 'RECIBO TARJETA CREDITO 8802';
const charge = (over: object = {}) => ({ type: 'expense', amount: 200, occurredAt: DAY, title: RECEIPT, ...over });
const received = (over: object = {}) => charge({ type: 'income', title: 'PAGO RECIBIDO', ...over });

test('a charge that is a recorded transfer is flagged, joins it, and is a duplicate from then on', async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.VISA });
  const before = await s.money();

  const [row] = (await s.preview([charge()])).rows;
  assert.equal(row!.duplicate, false);
  const { key, ...match } = row!.transfers[0]!;
  assert.deepEqual(match, {
    transferId: s.transfers()[0]!.id,
    kind: 'recorded',
    other: 'Visa',
    on: DAY,
    amount: 200,
    inTransit: false,
    suggested: true,
  });

  const result = await s.run([charge({ transfer: key })]);
  assert.deepEqual([result.created, result.matched, result.skipped], [0, 1, 0]);
  assert.deepEqual(await s.money(), before);
  assert.equal(s.movements().length, 0);

  // The day of the user's record stays; the bank's one is what recognises the statement again.
  assert.equal((await s.run([charge()])).skipped, 1);
  assert.deepEqual(await s.money(), before);
});

test('without a pick it is a movement of its own, so two real ones are both recorded', async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.VISA });
  assert.equal((await s.run([charge()])).created, 1);

  // Joined by one charge, the transfer takes no second one: another of the same day is another movement.
  const other = await transferWorld();
  await other.transfer({ to: other.SAVINGS });
  const rows = [charge(), charge({ title: 'SUPERMERCADO' })];
  const preview = await other.preview(rows);
  assert.deepEqual(
    preview.rows.map((row) => row.transfers.map(({ suggested }) => suggested)),
    [[false], [false]],
  );
  const key = preview.rows[0]!.transfers[0]!.key;
  const result = await other.run([charge({ transfer: key }), rows[1]!]);
  assert.deepEqual([result.created, result.matched], [1, 1]);
  assert.deepEqual((await other.preview([charge({ title: 'OTRO' })])).rows[0]!.transfers, []);
});

test('each side takes its own line, in its own account', async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.SAVINGS });
  assert.deepEqual((await s.preview([received()])).rows[0]!.transfers, [], 'the origin expects no income');
  await s.join([charge()]);
  await s.join([received()], s.SAVINGS);
  assert.equal(s.movements().length, 0);
  assert.equal((await s.run([received()], s.SAVINGS)).skipped, 1);
});

test('a charge with the fee inside matches too, and so does one with an FX difference', async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.SAVINGS, fee: 3 });
  assert.equal((await s.preview([charge({ amount: 203 })])).rows[0]!.transfers.length, 1);
  assert.equal((await s.preview([charge()])).rows[0]!.transfers.length, 1);

  const fx = await transferWorld();
  await fx.spendOnCard(100, 'USD', 150);
  await fx.transfer({ to: fx.VISA, debtCurrency: 'USD', receivedAmount: 100 });
  assert.equal(fx.transfers()[0]!.sent, 15_000, 'the difference is an entry of its own');
  assert.equal((await fx.preview([charge()])).rows[0]!.transfers.length, 1);
});

test("the income of a transfer in transit marks it received, never before it left nor before that day's balance", async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.SAVINGS, inTransit: true, sentAt: `${DAY}T15:00:00.000Z` });
  assert.equal((await s.preview([received()], s.SAVINGS)).rows[0]!.transfers[0]!.inTransit, true);
  await s.join([received()], s.SAVINGS);
  assert.equal(s.transfers()[0]!.receivedAt, Date.parse(`${DAY}T15:00:00.000Z`));

  const next = await transferWorld();
  await next.transfer({ to: next.SAVINGS, inTransit: true, sentAt: `${DAY}T15:00:00.000Z` });
  await next.join([received({ occurredAt: '2026-11-11' })], next.SAVINGS);
  assert.equal(next.transfers()[0]!.receivedAt, next.startOf('2026-11-11'));

  // The user wrote down what the account held that day without this money, so it arrived after.
  const adjusted = await transferWorld();
  await adjusted.transfer({ to: adjusted.SAVINGS, inTransit: true, sentAt: `${DAY}T15:00:00.000Z` });
  const observed = Date.parse('2026-11-11T17:00:00Z');
  adjusted.sqlite
    .prepare(
      `insert into balance_adjustment (id, user_id, product_id, currency, observed_balance_cents, delta_cents, adjusted_at, created_at)
       values ('adjustment', ?, 'savings', 'EUR', 5000, 5000, ?, 1)`,
    )
    .run(adjusted.userId, observed);
  await adjusted.join([received({ occurredAt: '2026-11-11' })], adjusted.SAVINGS);
  assert.equal(adjusted.transfers()[0]!.receivedAt, observed + 1);
});

test('a movement turned into a transfer is a duplicate when its statement is imported again', async () => {
  const s = await transferWorld();
  await s.run([charge()]);
  await s.convert({ transactionId: s.movements()[0]!.id, otherSide: s.SAVINGS });
  const [row] = (await s.preview([charge()])).rows;
  assert.equal(row!.duplicate, true);
  assert.equal((await s.run([charge()])).skipped, 1);
  assert.equal(s.movements().length, 0);
});

test('a charge that may also be a bill is preselected as neither', async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.SAVINGS });
  await s.bill(200, DAY);
  const [row] = (await s.preview([charge()])).rows;
  assert.deepEqual([row!.bills.length, row!.transfers.length], [1, 1]);
  assert.deepEqual([row!.bills[0]!.suggested, row!.transfers[0]!.suggested], [false, false]);
});

test('a pick that is no longer possible, or picked twice, writes nothing', async () => {
  const s = await transferWorld();
  await s.transfer({ to: s.SAVINGS });
  const key = (await s.preview([charge()])).rows[0]!.transfers[0]!.key;
  assert.equal(
    await s.refused([charge({ transfer: key }), charge({ title: 'B', transfer: key })]),
    'transfer_match_twice',
  );
  assert.equal(await s.refused([charge({ transfer: key, bill: 'due:x' })]), 'invalid_input');
  await s.request(`/api/transfers/${s.transfers()[0]!.id}`, { method: 'DELETE', headers: { cookie: s.cookie } });
  assert.equal(await s.refused([charge({ title: 'OTHER' }), charge({ transfer: key })]), 'transfer_match_changed');
  assert.equal(s.movements().length, 0);
});

test('a transfer of another user or another account is never offered', async () => {
  const s = await transferWorld();
  await s.transfer({ from: s.SAVINGS, to: s.VISA });
  assert.deepEqual((await s.preview([charge()])).rows[0]!.transfers, []);
  const other = await s.signUp('other@example.com');
  s.sqlite.prepare('update transfer set user_id = ?').run(other.userId);
  assert.deepEqual((await s.preview([charge()], s.SAVINGS)).rows[0]!.transfers, []);
});

for (const cardFirst of [true, false])
  test(`the two movements of a card payment become one transfer from the import, ${cardFirst ? 'card' : 'account'} first`, async () => {
    const s = await transferWorld();
    await s.spendOnCard(200);
    const [first, second] = cardFirst
      ? ([
          [received(), s.VISA],
          [charge(), s.ACCOUNT],
        ] as const)
      : ([
          [charge(), s.ACCOUNT],
          [received(), s.VISA],
        ] as const);
    await s.run([first[0]], first[1]);
    const [row] = (await s.preview([second[0]], second[1])).rows;
    const [match] = row!.transfers;
    assert.deepEqual(
      [match!.kind, match!.other, match!.suggested, match!.transferId],
      ['payment', cardFirst ? 'Visa' : 'account', false, null],
    );
    const result = await s.run([{ ...second[0], transfer: match!.key }], second[1]);
    assert.deepEqual([result.created, result.matched], [0, 1]);

    assert.deepEqual(await s.money(), { account: -20_000, savings: 0, debt: 0 });
    // Only the purchase is left: neither an income nor a second expense (D3).
    assert.deepEqual(
      s.movements().map(({ title }) => title),
      ['PURCHASE'],
    );
    assert.equal((await s.run([charge()])).skipped, 1);
    assert.equal((await s.run([received()], s.VISA)).skipped, 1);

    await s.undo(s.transfers()[0]!.id);
    assert.deepEqual(
      s
        .movements()
        .map(({ title }) => title)
        .sort(),
      ['PAGO RECIBIDO', 'PURCHASE', RECEIPT],
    );
    assert.deepEqual(await s.money(), { account: -20_000, savings: 0, debt: 0 });
  });

test('a refund stays an income when nobody says otherwise', async () => {
  const s = await transferWorld();
  await s.run([charge({ title: 'SUPERMERCADO' })]);
  const [row] = (await s.preview([received({ title: 'DEVOLUCION' })], s.VISA)).rows;
  assert.equal(row!.transfers[0]!.suggested, false);
  await s.run([received({ title: 'DEVOLUCION' })], s.VISA);
  assert.equal(s.movements().length, 2);
});

test('a year of statement with twelve payments and joins stays inside the 50 queries of D1', async () => {
  const s = await transferWorld();
  const days = Array.from({ length: 12 }, (_, month) => `2025-${String(month + 1).padStart(2, '0')}-05`);
  // A different amount each month, so every row has one candidate.
  const payments = days.map((day, month) => charge({ occurredAt: day, amount: 100 + month }));
  const savings = days.map((day, month) => charge({ occurredAt: day, amount: 300 + month, title: 'AHORRO' }));
  await s.run(
    payments.map((row) => ({ ...row, type: 'income', title: 'PAGO RECIBIDO' })),
    s.VISA,
  );
  for (const row of savings)
    await s.transfer({ to: s.SAVINGS, amount: row.amount, sentAt: `${row.occurredAt}T12:00:00.000Z` });
  const rest = Array.from({ length: 476 }, (_, index) =>
    charge({ occurredAt: days[index % 12], amount: 1 + index / 100, title: `COMPRA ${index}` }),
  );
  const rows = [...payments, ...savings, ...rest];
  const preview = await s.counted(() => s.preview(rows));
  assert.ok(preview.queries < 50, `the preview took ${preview.queries}`);
  const picked = rows.map((row, index) => ({ ...row, transfer: preview.result.rows[index]!.transfers[0]?.key }));
  const { queries, result } = await s.counted(() => s.run(picked));
  assert.deepEqual([result.created, result.matched], [476, 24]);
  assert.ok(queries < 50, `the import took ${queries}`);
});

test('a transfer made from a movement typed by hand still takes its bank line', async () => {
  const s = await transferWorld();
  await s.ok('/transactions', {
    type: 'expense',
    amount: 200,
    source: s.ACCOUNT,
    categoryId: 'food',
    title: 'To savings',
    occurredAt: `${DAY}T15:00:00.000Z`,
  });
  await s.convert({ transactionId: s.movements()[0]!.id, otherSide: s.SAVINGS });
  await s.join([charge()]);
  assert.deepEqual(await s.money(), { account: -20_000, savings: 20_000, debt: 0 });
});

test('an edit made while a line joins the transfer keeps the line', async () => {
  const s = await transferWorld();
  const { id } = await s.transfer({ to: s.SAVINGS });
  const { batch } = s.d1;
  s.d1.batch = (async (list: D1PreparedStatement[]) => {
    s.d1.batch = batch;
    await s.join([charge()]);
    return batch.call(s.d1, list);
  }) as D1Database['batch'];
  await s.ok(`/transfers/${id}`, { amount: 210 }, 'PATCH');
  assert.equal((await s.preview([charge()])).rows[0]!.duplicate, true);
});

test('a card payment arrives on the day the card says, so a debt written down before it does not swallow it', async () => {
  const s = await transferWorld();
  await s.spendOnCard(200);
  await s.run([charge()]);
  s.adjustCard('2026-11-11T17:00:00Z', 20_000);
  await s.join([received({ occurredAt: '2026-11-12' })], s.VISA);
  assert.deepEqual(await s.money(), { account: -20_000, savings: 0, debt: 0 });
});
