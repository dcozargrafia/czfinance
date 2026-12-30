import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTestApp } from '../../test/app.ts';
import { seedConsent, seedProduct, seedSettings, seedSyncRow, stored } from '../../test/bank-sync-provider.ts';

const { createTransaction } = await import('../transactions/create-transaction.ts');
const { deleteTransaction } = await import('../transactions/delete-transaction.ts');
const { getForecast } = await import('../spending/get-forecast.ts');
const { getCalendar } = await import('../calendar/get-calendar.ts');
const { matchArrivals } = await import('./income-match.ts');
const { linkArrival, linkArrivalOrFail, isArrivalGuard } = await import('./settle-expected-income.ts');
const { listExpectedIncomes, listExpectedIncomesCents } = await import('./list-expected-incomes.ts');
const { createExpectedIncome } = await import('./create-expected-income.ts');
const { arriveExpectedIncome, listArrivalCandidates, reopenExpectedIncome, skipExpectedIncome } =
  await import('./answer-expected-income.ts');

// #247: an expected income and the real one are one income, whichever way the app hears of it.

const ACCOUNT = { type: 'product' as const, id: 'account' };

async function setup(t: TestContext, today: string, nextOn = today) {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  // After signing up, so the session is good on whatever day the test runs.
  t.mock.timers.enable({ apis: ['Date'], now: new Date(`${today}T12:00:00Z`) });
  seedSettings(app.sqlite, userId, 'Europe/Madrid');
  seedProduct(app.sqlite, userId, 'account');
  app.sqlite.exec(`insert into category (id, user_id, name, kind, created_at) values
    ('pay', '${userId}', 'Pay', 'income', 1), ('food', '${userId}', 'Food', 'expense', 1)`);
  const { id } = await createExpectedIncome(app.db, userId, {
    name: 'Salary',
    amount: 2000,
    frequency: 'monthly',
    nextOn,
  });
  const earn = (day: string, over: Partial<Parameters<typeof createTransaction>[2]> = {}) =>
    createTransaction(app.db, userId, {
      type: 'income',
      amount: 2000,
      source: ACCOUNT,
      categoryId: 'pay',
      occurredAt: `${day}T09:00:00.000Z`,
      ...over,
    });
  const item = async () => (await listExpectedIncomes(app.db, userId))[0]!;
  const forecast = () => getForecast(app.db, userId);
  const final = async () => (await forecast()).days.at(-1)!.balance;
  const links = () =>
    app.sqlite
      .prepare(`select paid_due_on as due from "transaction" where expected_income_id = ? order by 1`)
      .all(id)
      .map((row) => row.due);
  const goTo = (day: string) => t.mock.timers.setTime(Date.parse(`${day}T12:00:00Z`));
  return { ...app, userId, cookie, id, earn, item, forecast, final, links, goTo };
}

// The days the issue asks for: the first, the middle, the 30th and the 31st, and February.
for (const [today, dueOn, expected] of [
  ['2026-11-01', '2026-11-04', 2000],
  ['2026-11-15', '2026-11-20', 2000],
  ['2026-11-30', '2026-12-03', 2000],
  ['2026-12-31', '2027-01-02', 2000],
  ['2027-02-26', '2027-02-28', 4000],
  ['2028-02-27', '2028-02-29', 2000],
] as const)
  test(`on ${today}, an income that arrives before ${dueOn} is counted once`, async (t) => {
    const s = await setup(t, today, dueOn);
    // The payday and, from February 28, the one of March that day 30 reaches.
    assert.equal(await s.final(), expected);
    const created = await s.earn(today);
    assert.deepEqual([created.settledIncome?.name, created.settledIncome?.dueOn], ['Salary', dueOn]);
    assert.equal(await s.final(), expected);
    const { incomes } = await getCalendar(s.db, s.userId, 'en', { from: today, to: shift(dueOn) });
    assert.deepEqual(incomes, []);
  });

const shift = (day: string) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);

test('a late income stays in sight, out of the balance, until the user says what happened', async (t) => {
  const s = await setup(t, '2026-11-05');
  assert.equal(await s.final(), 4000, 'the one expected today and the next, on day 30');
  s.goTo('2026-11-06');
  const late = [{ id: s.id, name: 'Salary', amount: 2000, expectedOn: '2026-11-05' }];
  assert.deepEqual((await s.forecast()).lateIncomes, late);
  assert.equal(await s.final(), 2000, 'only December');
  s.goTo('2027-01-20');
  assert.deepEqual((await s.forecast()).lateIncomes, late, 'weeks later it still waits');
  assert.equal((await s.item()).nextOn, '2026-11-05');

  await skipExpectedIncome(s.db, s.userId, s.id, {});
  assert.deepEqual([(await s.item()).nextOn, (await s.item()).undoableSkip], ['2026-12-05', '2026-11-05']);
  await reopenExpectedIncome(s.db, s.userId, s.id, { dueOn: '2026-11-05' });
  assert.equal((await s.item()).nextOn, '2026-11-05');
});

test('the user says which income it was, and takes it back', async (t) => {
  const s = await setup(t, '2026-11-05');
  s.goTo('2026-11-20');
  const { id, settledIncome } = await s.earn('2026-11-18', { amount: 1500, title: 'Transfer' });
  assert.equal(settledIncome, null, 'another amount, 13 days late: the app does not guess');
  const candidates = await listArrivalCandidates(s.db, s.userId, s.id, undefined);
  assert.deepEqual(candidates, [
    {
      id,
      title: 'Transfer',
      currency: 'EUR',
      amount: 1500,
      day: '2026-11-18',
    },
  ]);

  const settled = await arriveExpectedIncome(s.db, s.userId, s.id, { transactionId: id });
  assert.deepEqual([settled.dueOn, settled.nextOn], ['2026-11-05', '2026-12-05']);
  assert.deepEqual((await s.item()).lastArrival, {
    transactionId: id,
    dueOn: '2026-11-05',
    day: '2026-11-18',
    amount: 1500,
  });
  assert.deepEqual(await listArrivalCandidates(s.db, s.userId, s.id, undefined), [], 'it is one income once');
  await assert.rejects(arriveExpectedIncome(s.db, s.userId, s.id, { transactionId: id }), {
    code: 'expected_income_settled',
  });
  await assert.rejects(skipExpectedIncome(s.db, s.userId, s.id, { dueOn: '2026-11-05' }), {
    code: 'expected_income_settled',
  });

  await reopenExpectedIncome(s.db, s.userId, s.id, { dueOn: '2026-11-05' });
  assert.equal((await s.item()).nextOn, '2026-11-05');
  assert.deepEqual(s.links(), []);
  await assert.rejects(reopenExpectedIncome(s.db, s.userId, s.id, { dueOn: '2026-11-05' }), {
    code: 'expected_income_not_undoable',
  });
});

test('deleting the income, or making it an expense, asks about its date again', async (t) => {
  const s = await setup(t, '2026-11-05');
  const { id } = await s.earn('2026-11-05');
  assert.equal((await s.item()).nextOn, '2026-12-05');
  s.sqlite.exec(`update "transaction" set type = 'expense', category_id = 'food' where id = '${id}'`);
  assert.equal((await s.item()).nextOn, '2026-11-05');
  s.sqlite.exec(`update "transaction" set type = 'income', category_id = 'pay' where id = '${id}'`);
  assert.equal((await s.item()).nextOn, '2026-12-05');
  await deleteTransaction(s.db, s.userId, id);
  assert.equal((await s.item()).nextOn, '2026-11-05');
});

test('an income recorded for a date the user names is that one, whatever its amount', async (t) => {
  const s = await setup(t, '2026-11-05');
  s.goTo('2026-11-25');
  const expected = { id: s.id, dueOn: '2026-11-05' };
  assert.equal(
    (await s.earn('2026-11-25', { amount: 900, expectedIncome: expected })).settledIncome?.dueOn,
    '2026-11-05',
  );
  await assert.rejects(s.earn('2026-11-25', { amount: 900, expectedIncome: expected }), {
    code: 'expected_income_settled',
  });
  await assert.rejects(s.earn('2026-11-25', { type: 'expense', categoryId: 'food', expectedIncome: expected }), {
    code: 'invalid_input',
  });
  assert.equal(s.sqlite.prepare('select count(*) as n from "transaction"').get()!.n, 1);
});

test('two incomes at once never settle the same date, and both are recorded', async (t) => {
  const s = await setup(t, '2026-11-05');
  const both = await Promise.all([s.earn('2026-11-05'), s.earn('2026-11-05')]);
  assert.equal(both.filter((created) => created.settledIncome).length, 1);
  assert.equal(s.sqlite.prepare('select count(*) as n from "transaction"').get()!.n, 2);
  assert.deepEqual(s.links(), ['2026-11-05']);
});

test('the write itself refuses a date answered after it was read', async (t) => {
  const s = await setup(t, '2026-11-05');
  const incomes = await listExpectedIncomesCents(s.db, s.userId);
  const [match] = matchArrivals([{ day: '2026-11-05', amountCents: 200_000, currency: 'EUR', text: '' }], incomes);
  const add = (id: string) =>
    s.sqlite
      .exec(`insert into "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at)
      values ('${id}', '${s.userId}', 'income', 200000, 'EUR', 'account', 'pay', ${Date.now()})`);
  for (const id of ['first', 'second', 'third']) add(id);

  assert.equal((await linkArrival(s.db, s.userId, 'first', match!)).length, 1);
  assert.equal((await linkArrival(s.db, s.userId, 'second', match!)).length, 0);
  await assert.rejects(linkArrivalOrFail(s.db, s.userId, 'second', match!), isArrivalGuard);
  // Skipped, deleted or moved meanwhile: the same.
  s.sqlite.exec(`update "transaction" set expected_income_id = null, paid_due_on = null;
    update expected_income set settled_on = '2026-11-05'`);
  assert.equal((await linkArrival(s.db, s.userId, 'third', match!)).length, 0);
  s.sqlite.exec(`update expected_income set settled_on = null, next_on = '2026-11-08'`);
  assert.equal((await linkArrival(s.db, s.userId, 'third', match!)).length, 0);
  assert.equal((await linkArrival(s.db, 'someone-else', 'third', match!)).length, 0);
});

test('an import settles each date once, says so, and a second import settles nothing', async (t) => {
  const s = await setup(t, '2026-12-10', '2026-12-05');
  s.sqlite.exec(`update expected_income set settled_on = null, next_on = '2026-11-05'`);
  const run = async (dryRun: boolean) => {
    const rows = [
      { type: 'income', amount: 2000, occurredAt: '2026-11-04', title: 'ACME', externalId: 'a' },
      { type: 'income', amount: 2000, occurredAt: '2026-11-06', title: 'Refund', externalId: 'b' },
      { type: 'income', amount: 2000, occurredAt: '2026-12-05', title: 'ACME', externalId: 'c' },
      { type: 'expense', amount: 2000, occurredAt: '2026-12-05', title: 'Rent', externalId: 'd' },
    ];
    const res = await s.request('/api/transactions/import', stored(s.cookie, { source: ACCOUNT, rows, dryRun }));
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()) as { created: number; settledIncomes: { dueOn: string }[] };
  };
  assert.deepEqual((await run(true)).settledIncomes, []);
  assert.deepEqual(s.links(), []);
  const real = await run(false);
  assert.equal(real.created, 4);
  assert.deepEqual(
    real.settledIncomes.map(({ dueOn }) => dueOn),
    ['2026-11-05', '2026-12-05'],
  );
  assert.deepEqual(s.links(), ['2026-11-05', '2026-12-05']);

  // The user says the first was not it. The same statement again does not take the date back.
  await reopenExpectedIncome(s.db, s.userId, s.id, { dueOn: '2026-11-05' });
  const again = await run(false);
  assert.deepEqual([again.created, again.settledIncomes], [0, []]);
  assert.deepEqual(s.links(), ['2026-12-05']);
});

test('accepting a bank row says which expected income it was', async (t) => {
  const s = await setup(t, '2026-11-05');
  seedConsent(s.sqlite, s.userId, { id: 'connection', aspspName: 'Openbank' }, [
    { hash: 'hash', uid: 'link', productId: 'account' },
  ]);
  seedSyncRow(s.sqlite, s.userId, {
    id: 'row',
    linkId: 'link',
    externalId: 'bank-1',
    type: 'income',
    amountCents: 200_000,
    bookedOn: '2026-11-04',
  });
  const res = await s.request('/api/bank-sync/inbox/accept', stored(s.cookie, { rowIds: ['row'] }));
  const body = (await res.json()) as { accepted: number; settledIncomes: { name: string; dueOn: string }[] };
  assert.equal(body.accepted, 1);
  assert.deepEqual(
    body.settledIncomes.map(({ name, dueOn }) => [name, dueOn]),
    [['Salary', '2026-11-05']],
  );
});

test('the routes answer over HTTP', async (t) => {
  const s = await setup(t, '2026-11-05');
  const { id } = await s.earn('2026-11-05', { amount: 5 });
  const post = async (path: string, body: object) =>
    (await s.request(`/api/incomes/${s.id}/${path}`, stored(s.cookie, body))).status;
  const candidates = await s.request(`/api/incomes/${s.id}/candidates?dueOn=2026-11-05`, {
    headers: { cookie: s.cookie },
  });
  assert.equal(((await candidates.json()) as unknown[]).length, 1);
  assert.equal(await post('arrival', { transactionId: id, dueOn: '2026-11-05' }), 200);
  assert.equal(await post('reopen', { dueOn: '2026-11-05' }), 200);
  assert.equal(await post('skip', { dueOn: '2026-11-05' }), 200);
  assert.equal(await post('skip', { dueOn: '2026-11-05' }), 409);
});

test('the migration answers what fell before it, and links no income recorded before', () => {
  const migrations = fileURLToPath(new URL('../../../migrations/', import.meta.url).href);
  const files = readdirSync(migrations)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  const read = (name: string) => readFileSync(join(migrations, name), 'utf8');
  const at = files.findIndex((name) => read(name).includes('ADD `settled_on`'));
  const sqlite = new DatabaseSync(':memory:');
  for (const name of files.slice(0, at)) sqlite.exec(read(name));
  sqlite.exec(`PRAGMA foreign_keys = OFF;
    insert into expected_income (id, user_id, name, amount_cents, currency, frequency, next_on, active, created_at)
    values ('salary', 'ana', 'Salary', 100, 'EUR', 'monthly', '2026-01-05', 1, 1);
    insert into "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at)
    values ('old', 'ana', 'income', 100, 'EUR', 'account', 'pay', 1);`);
  sqlite.exec(read(files[at]!));
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  assert.equal(sqlite.prepare('select settled_on as day from expected_income').get()!.day, yesterday);
  assert.equal(sqlite.prepare('select expected_income_id as id from "transaction"').get()!.id, null);
  const fk = sqlite.prepare(
    `select on_delete as rule from pragma_foreign_key_list('transaction') where "table" = 'expected_income'`,
  );
  assert.equal(fk.get()!.rule, 'SET NULL');
});
