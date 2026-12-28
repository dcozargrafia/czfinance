import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { seedConsent, seedProduct, seedSettings, seedSyncRow, stored } from '../../test/bank-sync-provider.ts';

const { createRecurringExpense } = await import('./create-recurring-expense.ts');
const { deleteTransaction } = await import('../transactions/delete-transaction.ts');
const { getForecast } = await import('../spending/get-forecast.ts');
const { convertRecurringExpense } = await import('../recurring-transfers/convert-recurring-expense.ts');

// #173: a bill skipped or confirmed by mistake waits again on its own date.

const DUE = '2026-11-10';
const NEXT = '2026-12-10';

async function setup() {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId);
  for (const id of ['account', 'savings']) seedProduct(app.sqlite, userId, id);
  app.sqlite.exec(
    `insert into category (id, user_id, name, kind, created_at) values ('subs', '${userId}', 'Subscriptions', 'expense', 1);`,
  );
  seedConsent(app.sqlite, userId, { id: 'connection', aspspName: 'Openbank' }, [
    { hash: 'hash', uid: 'link', productId: 'account' },
  ]);
  const { id: bill } = await createRecurringExpense(app.db, userId, {
    name: 'Netflix',
    amount: 12.99,
    source: { type: 'product', id: 'account' },
    categoryId: 'subs',
    frequency: 'monthly',
    startsOn: DUE,
  });
  const post = async (path: string, body: object = {}) => {
    const res = await app.request(`/api${path}`, stored(cookie, body));
    return { status: res.status, body: await res.json() };
  };
  const confirm = async (day = DUE) => {
    const res = await post(`/recurring-expenses/${bill}/confirm`, { occurredAt: `${day}T12:00:00.000Z` });
    return (res.body as { transaction: { id: string } }).transaction.id;
  };
  const skip = () => post(`/recurring-expenses/${bill}/skip`);
  const undoSkip = (dueOn = DUE) => post(`/recurring-expenses/${bill}/undo-skip`, { dueOn });
  const remove = async (id: string) => {
    const res = await app.request(`/api/transactions/${id}`, { method: 'DELETE', headers: { cookie } });
    return { status: res.status, body: (await res.json()) as { reopenedOn?: string | null; backInInbox?: boolean } };
  };
  const row = (query: string) => ({ ...app.sqlite.prepare(query).get() }) as Record<string, string | number | null>;
  const dueOn = () => row('select next_due_on as due from recurring_expense').due;
  const movements = () => row('select count(*) as n from "transaction"').n;
  const inboxRow = () => row('select status, transaction_id as movement from bank_sync_row');
  const get = async (path: string) => (await app.request(`/api${path}`, { headers: { cookie } })).json();
  const inbox = async () => {
    const { groups } = (await get('/bank-sync/inbox')) as { groups: { rows: { bills: { key: string }[] }[] }[] };
    return groups.flatMap((group) => group.rows);
  };
  /** The bank's charge, accepted as whatever the bill offers: a payment, or the expense already recorded. */
  const acceptCharge = async () => {
    seedSyncRow(app.sqlite, userId, {
      id: 'row',
      linkId: 'link',
      externalId: 'external',
      bookedOn: DUE,
      amountCents: 1299,
      title: 'NETFLIX.COM',
    });
    const [waiting] = await inbox();
    await post('/bank-sync/inbox/accept', { rowIds: ['row'], bills: { row: waiting!.bills[0]!.key } });
    assert.equal(inboxRow().status, 'accepted');
    return row('select id from "transaction"').id as string;
  };
  const balance = async () =>
    (await getForecast(app.db, userId, new Date(`${DUE}T18:00:00Z`))).days.at(-1)!.balance as number;
  return {
    ...app,
    userId,
    cookie,
    bill,
    post,
    get,
    confirm,
    skip,
    undoSkip,
    remove,
    row,
    dueOn,
    movements,
    inbox,
    inboxRow,
    acceptCharge,
    balance,
  };
}

test('a skipped bill waits again with its date, once, and the forecast counts it again', async () => {
  const s = await setup();
  const before = await s.balance();
  assert.deepEqual((await s.skip()).body, { nextDueOn: NEXT, skippedOn: DUE });
  assert.notEqual(await s.balance(), before);
  const [listed] = (await s.get('/recurring-expenses')) as { undoableSkip: string }[];
  assert.equal(listed!.undoableSkip, DUE);

  assert.equal((await s.undoSkip()).status, 200);
  assert.equal(s.dueOn(), DUE);
  assert.equal(await s.balance(), before);

  const again = await s.undoSkip();
  assert.deepEqual([again.status, (again.body as { code: string }).code], [409, 'recurring_skip_not_undoable']);
  assert.equal(s.dueOn(), DUE);
});

test('a skip is not undone once a later date was settled, and is again when that one is undone', async () => {
  const s = await setup();
  await s.skip();
  const december = await s.confirm(NEXT);
  assert.equal((await s.undoSkip()).status, 409);
  assert.equal(s.dueOn(), '2027-01-10');
  await s.remove(december);
  assert.equal(s.dueOn(), NEXT);
  assert.equal((await s.undoSkip()).status, 200);
  assert.equal(s.dueOn(), DUE);
});

test('an undo that names another due date changes nothing', async () => {
  const s = await setup();
  await s.skip();
  await s.skip();
  assert.equal((await s.undoSkip(DUE)).status, 409);
  assert.equal((await s.undoSkip(NEXT)).status, 200);
  assert.equal(s.dueOn(), NEXT);
});

test('deleting a confirmed expense, late and edited too, puts its due date back', async () => {
  const s = await setup();
  const before = await s.balance();
  const id = await s.confirm('2026-11-19');
  const edited = await s.request(`/api/transactions/${id}`, {
    ...stored(s.cookie, { amount: 20 }),
    method: 'PATCH',
  });
  assert.equal(edited.status, 200);
  const { body } = await s.remove(id);
  assert.deepEqual([body.reopenedOn, body.backInInbox], [DUE, false]);
  assert.deepEqual([s.dueOn(), s.movements()], [DUE, 0]);
  assert.equal(await s.balance(), before);
});

test('deleting an older payment keeps the date of the newer one', async () => {
  const s = await setup();
  const november = await s.confirm(DUE);
  const december = await s.confirm(NEXT);
  const listed = (await s.get('/transactions')) as { id: string; reopensDueOn: string | null }[];
  assert.deepEqual(
    new Map(listed.map((item) => [item.id, item.reopensDueOn])),
    new Map([
      [december, NEXT],
      [november, null],
    ]),
  );

  assert.equal((await s.remove(november)).body.reopenedOn, null);
  assert.equal(s.dueOn(), '2027-01-10');
  assert.equal((await s.remove(december)).body.reopenedOn, NEXT);
  assert.equal(s.dueOn(), NEXT);
});

test('two deletes at once put the date back one time', async () => {
  const s = await setup();
  const id = await s.confirm();
  await Promise.allSettled([deleteTransaction(s.db, s.userId, id), deleteTransaction(s.db, s.userId, id)]);
  assert.equal(s.dueOn(), DUE);
  await s.confirm();
  assert.equal((await s.remove(id)).status, 404);
  assert.equal(s.dueOn(), NEXT);
});

test('a charge that paid the bill goes back to the inbox and can pay it again', async () => {
  const s = await setup();
  const id = await s.acceptCharge();
  const [listed] = (await s.get('/transactions')) as { bankCharge: string | null }[];
  assert.equal(listed!.bankCharge, 'inbox');

  const { body } = await s.remove(id);
  assert.deepEqual([body.reopenedOn, body.backInInbox], [DUE, true]);
  assert.deepEqual([s.dueOn(), s.movements()], [DUE, 0]);
  assert.deepEqual(s.inboxRow(), { status: 'pending', movement: null });

  const [waiting] = await s.inbox();
  await s.post('/bank-sync/inbox/accept', { rowIds: ['row'], bills: { row: waiting!.bills[0]!.key } });
  assert.deepEqual([s.dueOn(), s.movements(), s.inboxRow().status], [NEXT, 1, 'accepted']);
});

test('a charge joined to a confirmed expense goes back to the inbox too', async () => {
  const s = await setup();
  await s.confirm('2026-11-12');
  const id = await s.acceptCharge();
  assert.equal(s.movements(), 1);
  await s.remove(id);
  assert.deepEqual([s.dueOn(), s.movements()], [DUE, 0]);
  assert.deepEqual(s.inboxRow(), { status: 'pending', movement: null });
});

test('a statement row that paid the bill puts its date back, and can be imported again', async () => {
  const s = await setup();
  const rows = [
    { type: 'expense', amount: 12.99, occurredAt: DUE, title: 'NETFLIX.COM', bill: `due:${s.bill}:${DUE}` },
  ];
  const load = () =>
    s.post('/transactions/import', { source: { type: 'product', id: 'account' }, rows, dryRun: false });
  await load();
  assert.equal(s.dueOn(), NEXT);
  await s.remove(s.row('select id from "transaction"').id as string);
  assert.deepEqual([s.dueOn(), s.movements()], [DUE, 0]);
  await load();
  assert.deepEqual([s.dueOn(), s.movements()], [NEXT, 1]);
});

test('a date that waits again is not announced twice', async () => {
  const s = await setup();
  const stamps = 'select notified_on as hook, push_notified_on as push from recurring_expense';
  s.sqlite.exec(`update recurring_expense set notified_on = '${DUE}', push_notified_on = '${DUE}'`);
  await s.skip();
  await s.undoSkip();
  await s.remove(await s.confirm());
  assert.equal(s.dueOn(), DUE);
  assert.deepEqual(s.row(stamps), { hook: DUE, push: DUE });
});

test('a stopped bill keeps its date, and its last skip moves to the recurring transfer', async () => {
  const s = await setup();
  await s.skip();
  await convertRecurringExpense(s.db, s.userId, {
    id: s.bill,
    to: { type: 'product', id: 'savings' },
    history: 'convert',
  });
  assert.equal((await s.undoSkip()).status, 409);
  const [transfer] = (await s.get('/recurring-transfers')) as { id: string; undoableSkip: string }[];
  assert.equal(transfer!.undoableSkip, DUE);
  assert.equal((await s.post(`/recurring-transfers/${transfer!.id}/undo-skip`, { dueOn: DUE })).status, 200);
});

test('another user can neither undo a skip nor delete the expense', async () => {
  const s = await setup();
  const id = await s.confirm();
  await s.skip();
  const other = await s.signUp('beto@example.com');
  const res = await s.request(`/api/recurring-expenses/${s.bill}/undo-skip`, stored(other.cookie, { dueOn: NEXT }));
  assert.equal(res.status, 404);
  await assert.rejects(deleteTransaction(s.db, other.userId, id), { code: 'transaction_not_found' });
  assert.equal(s.dueOn(), '2027-01-10');
});
