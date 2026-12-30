import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import {
  seedConsent,
  seedProduct,
  seedSettings,
  seedSyncRow,
  stored,
  syncRows,
} from '../../test/bank-sync-provider.ts';
import type { ImportView } from './import-transactions.ts';

const { createRecurringExpense } = await import('../recurring-expenses/create-recurring-expense.ts');
const { confirmRecurringExpense } = await import('../recurring-expenses/confirm-recurring-expense.ts');
const { getForecast } = await import('../spending/get-forecast.ts');

// #171: a recurring expense and its bank charge are one expense, whichever arrives first.

const DAY = '2026-11-10';
const NETFLIX = 'NETFLIX.COM AMSTERDAM';
type Source = { type: 'product' | 'card'; id: string };
const ACCOUNT: Source = { type: 'product', id: 'account' };

async function setup() {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId);
  for (const id of ['account', 'savings']) seedProduct(app.sqlite, userId, id);
  app.sqlite.exec(`
    insert into card (id, user_id, product_id, kind, name, created_at) values ('debit', '${userId}', 'account', 'debit', 'Debit', 1);
    insert into category (id, user_id, name, kind, created_at) values ('subs', '${userId}', 'Subscriptions', 'expense', 1);
  `);
  seedConsent(app.sqlite, userId, { id: 'connection', aspspName: 'Openbank' }, [
    { hash: 'hash', uid: 'link', productId: 'account' },
    { hash: 'hash-2', uid: 'link-2', productId: 'savings' },
  ]);

  const bill = async (over: { name?: string; amount?: number; source?: Source; startsOn?: string } = {}) =>
    (
      await createRecurringExpense(app.db, userId, {
        name: 'Netflix',
        amount: 12.99,
        source: ACCOUNT,
        categoryId: 'subs',
        frequency: 'monthly',
        startsOn: DAY,
        ...over,
      })
    ).id;
  const confirm = (id: string, day = DAY, amount?: number) =>
    confirmRecurringExpense(app.db, userId, { id, occurredAt: `${day}T12:00:00.000Z`, amount });
  const send = (rows: object[], dryRun: boolean) =>
    app.request('/api/transactions/import', stored(cookie, { source: ACCOUNT, rows, dryRun }));
  const run = async (rows: object[], dryRun = false) => {
    const res = await send(rows, dryRun);
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()) as ImportView;
  };
  const refused = async (rows: object[]) => ((await (await send(rows, false)).json()) as { code: string }).code;
  const movements = () =>
    app.sqlite
      .prepare(
        `select id, title, statement_title as statement, amount_cents as cents, category_id as category, recurring_expense_id as bill,
          product_id as product, card_id as card, external_id as external, date(occurred_at / 1000, 'unixepoch') as day
         from "transaction" order by occurred_at, title`,
      )
      .all()
      .map((row) => ({ ...row })) as Record<string, string | number | null>[];
  const dueOn = (id: string) =>
    (app.sqlite.prepare('select next_due_on as due from recurring_expense where id = ?').get(id) as { due: string })
      .due;
  const inbox = async () => {
    const res = await app.request('/api/bank-sync/inbox', { headers: { cookie } });
    const { groups } = (await res.json()) as { groups: { rows: { id: string; bills: { key: string }[] }[] }[] };
    return new Map(groups.flatMap((group) => group.rows.map((row) => [row.id, row] as const)));
  };
  const accept = (body: object) => app.request('/api/bank-sync/inbox/accept', stored(cookie, body));
  return { ...app, userId, cookie, bill, confirm, run, refused, movements, dueOn, inbox, accept };
}

const charge = (over: object = {}) => ({ type: 'expense', amount: 12.99, occurredAt: DAY, title: NETFLIX, ...over });

test('confirmed, then imported: the preview flags it and the charge joins the expense', async () => {
  const s = await setup();
  const id = await s.bill();
  await s.confirm(id, '2026-11-12', 12);

  const [row] = (await s.run([charge()], true)).rows;
  assert.equal(row!.duplicate, false);
  assert.equal(row!.bills.length, 1);
  assert.deepEqual(
    { ...row!.bills[0], key: '' },
    {
      key: '',
      name: 'Netflix',
      dueOn: null,
      recordedOn: '2026-11-12',
      amount: 12,
      suggested: true,
    },
  );

  const result = await s.run([charge({ bill: row!.bills[0]!.key })]);
  assert.deepEqual([result.created, result.joined, result.skipped], [0, 1, 0]);
  const [only, ...rest] = s.movements();
  assert.equal(rest.length, 0);
  // The bank's amount, day and text; the user's title, category and bill.
  assert.deepEqual(
    [only!.title, only!.category, only!.bill, only!.cents, only!.day, only!.statement],
    ['Netflix', 'subs', id, 1299, DAY, NETFLIX],
  );
  assert.equal(s.dueOn(id), '2026-12-10');

  // The same statement again is a plain duplicate.
  assert.equal((await s.run([charge()])).skipped, 1);
  assert.equal(s.movements().length, 1);
});

test('imported while pending: the charge pays the bill and the forecast stops subtracting it', async () => {
  const s = await setup();
  const id = await s.bill();
  const now = new Date(`${DAY}T18:00:00Z`);
  const lastDay = async () => (await getForecast(s.db, s.userId, now)).days.at(-1)!.balance;
  // The one due today, and the one of the 10th of December, the last day of the window.
  assert.equal(await lastDay(), -25.98);

  const [row] = (await s.run([charge()], true)).rows;
  assert.equal(row!.bills[0]!.dueOn, DAY);
  assert.equal(s.dueOn(id), DAY, 'a preview pays nothing');
  await s.run([charge({ bill: row!.bills[0]!.key })]);

  const [only] = s.movements();
  assert.deepEqual([only!.title, only!.category, only!.bill, only!.statement], ['Netflix', 'subs', id, NETFLIX]);
  assert.equal(s.dueOn(id), '2026-12-10');
  // The charge took the place of today's: a third one would mean it was subtracted again.
  assert.equal(await lastDay(), -25.98);
});

test('without a pick the charge is an expense of its own, so two real purchases are both recorded', async () => {
  const s = await setup();
  const id = await s.bill();
  await s.confirm(id);
  await s.run([charge()]);
  assert.equal(s.movements().length, 2);

  const other = await setup();
  const pending = await other.bill();
  const { created } = await other.run([charge(), charge({ title: 'CENA' })]);
  assert.equal(created, 2);
  assert.equal(other.dueOn(pending), DAY);
});

test('a bill paid with the debit card is found on its account, once', async () => {
  const s = await setup();
  const id = await s.bill({ source: { type: 'card', id: 'debit' } });
  await s.confirm(id);
  const [row] = (await s.run([charge()], true)).rows;
  await s.run([charge({ bill: row!.bills[0]!.key })]);
  assert.deepEqual(
    s.movements().map((movement) => [movement.card, movement.product]),
    [['debit', null]],
  );
  assert.equal((await s.run([charge()])).skipped, 1);
  assert.equal(s.movements().length, 1);

  const pending = await setup();
  await pending.bill({ source: { type: 'card', id: 'debit' } });
  assert.equal((await pending.run([charge()], true)).rows[0]!.bills.length, 1);
});

test('a bill of another account or another user is never offered', async () => {
  const s = await setup();
  await s.bill({ source: { type: 'product', id: 'savings' } });
  assert.deepEqual((await s.run([charge()], true)).rows[0]!.bills, []);

  const eve = await s.signUp('eve@example.com');
  seedSettings(s.sqlite, eve.userId);
  seedProduct(s.sqlite, eve.userId, 'eve-account');
  const id = await s.bill();
  const res = await s.request(
    '/api/transactions/import',
    stored(eve.cookie, {
      source: { type: 'product', id: 'eve-account' },
      rows: [charge({ bill: `due:${id}:${DAY}` })],
      dryRun: false,
    }),
  );
  assert.equal(((await res.json()) as { code: string }).code, 'bill_changed');
  assert.equal(s.dueOn(id), DAY);
});

test('a pick that is stale, repeated or out of order writes nothing', async () => {
  const s = await setup();
  const id = await s.bill();
  const key = (day: string) => `due:${id}:${day}`;
  assert.equal(
    await s.refused([charge({ bill: key(DAY) }), charge({ title: 'CENA', bill: key(DAY) })]),
    'bill_paid_twice',
  );
  assert.equal(await s.refused([charge({ occurredAt: '2026-12-10', bill: key('2026-12-10') })]), 'bill_earlier_due');
  await s.confirm(id);
  assert.equal(await s.refused([charge({ title: 'CENA' }), charge({ bill: key(DAY) })]), 'bill_changed');
  assert.equal(s.movements().length, 1);
  assert.equal(s.dueOn(id), '2026-12-10');
});

test('two months in one statement pay two due dates', async () => {
  const s = await setup();
  const id = await s.bill();
  const rows = [charge({ occurredAt: '2026-12-11' }), charge()];
  const preview = await s.run(rows, true);
  await s.run(rows.map((row, index) => ({ ...row, bill: preview.rows[index]!.bills.find((b) => b.suggested)!.key })));
  assert.equal(s.dueOn(id), '2027-01-10');
  assert.equal(s.movements().length, 2);
});

test('a bill moved between the check and the write fails the whole batch', async () => {
  const s = await setup();
  const id = await s.bill();
  const { advanceBill, isBillGuard } = await import('../recurring-expenses/bill-payments.ts');
  const { recurringExpense } = await import('../recurring-expenses/recurring-expense.schema.ts');
  const rename = s.db.update(recurringExpense).set({ name: 'Changed' });
  const schedule = { startsOn: DAY, frequency: 'monthly' as const };
  await assert.rejects(
    async () => s.db.batch([rename, advanceBill(s.db, s.userId, { id, ...schedule, from: '2026-10-10', to: DAY })]),
    (error) => isBillGuard(error),
  );
  assert.equal(s.dueOn(id), DAY);
  assert.equal((s.sqlite.prepare('select name from recurring_expense').get() as { name: string }).name, 'Netflix');
});

test('the inbox joins a confirmed bill and pays a pending one', async () => {
  const s = await setup();
  const confirmed = await s.bill();
  await s.confirm(confirmed);
  const gym = await s.bill({ name: 'Gym', amount: 30 });
  const netflixRow = seedSyncRow(s.sqlite, s.userId, {
    linkId: 'link',
    externalId: 'ref-1',
    amountCents: 1299,
    bookedOn: '2026-11-11',
    title: NETFLIX,
  });
  const gymRow = seedSyncRow(s.sqlite, s.userId, {
    linkId: 'link',
    externalId: 'ref-2',
    amountCents: 3000,
    bookedOn: DAY,
    title: 'RECIBO 0042',
  });

  const rows = await s.inbox();
  const bills = Object.fromEntries([netflixRow, gymRow].map((id) => [id, rows.get(id)!.bills[0]!.key]));
  const res = await s.accept({ rowIds: [netflixRow, gymRow], bills });
  assert.deepEqual(await res.json(), { accepted: 2, settledIncomes: [], skipped: [] });
  assert.deepEqual(
    s.movements().map((movement) => [movement.title, movement.bill, movement.external]),
    [
      ['Gym', gym, 'ref-2'],
      ['Netflix', confirmed, 'ref-1'],
    ],
  );
  assert.equal(s.dueOn(gym), '2026-12-10');
  assert.deepEqual(
    syncRows(s.sqlite).map((row) => row.status),
    ['accepted', 'accepted'],
  );
});

test('a stale bill in one account books nothing in the others', async () => {
  const s = await setup();
  const id = await s.bill({ source: { type: 'product', id: 'savings' } });
  const first = seedSyncRow(s.sqlite, s.userId, { linkId: 'link', externalId: 'ref-1', bookedOn: DAY });
  const second = seedSyncRow(s.sqlite, s.userId, {
    linkId: 'link-2',
    externalId: 'ref-2',
    amountCents: 1299,
    bookedOn: DAY,
    title: NETFLIX,
  });
  const key = (await s.inbox()).get(second)!.bills[0]!.key;
  await s.confirm(id);
  const res = await s.accept({ rowIds: [first, second], bills: { [second]: key } });
  assert.equal(res.status, 409);
  assert.equal(s.movements().length, 1);
});
