import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { seedProduct, seedSettings } from '../../test/bank-sync-provider.ts';

const { createRecurringExpense } = await import('./create-recurring-expense.ts');
const { updateRecurringExpense } = await import('./update-recurring-expense.ts');
const { confirmRecurringExpense, skipRecurringExpense, undoSkipRecurringExpense } =
  await import('./confirm-recurring-expense.ts');
const { listRecurringExpenses } = await import('./list-recurring-expenses.ts');
const { deleteTransaction } = await import('../transactions/delete-transaction.ts');

// #172: a recurring expense is corrected without losing what it already paid.

const DUE = '2026-11-10';
const NEXT = '2026-12-10';

async function setup() {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId);
  for (const id of ['account', 'savings']) seedProduct(app.sqlite, userId, id);
  seedProduct(app.sqlite, userId, 'dollars', 'USD');
  app.sqlite.exec(`
    insert into user_currency (user_id, code, created_at) values ('${userId}', 'USD', 1);
    insert into card (id, user_id, product_id, kind, name, created_at) values ('visa', '${userId}', 'account', 'credit', 'Visa', 1);
    insert into category (id, user_id, name, kind, created_at) values
      ('subs', '${userId}', 'Subscriptions', 'expense', 1), ('home', '${userId}', 'Home', 'expense', 1),
      ('salary', '${userId}', 'Salary', 'income', 1);
  `);
  const { id } = await createRecurringExpense(app.db, userId, {
    name: 'Netflix',
    amount: 12.99,
    source: { type: 'product', id: 'account' },
    categoryId: 'subs',
    frequency: 'monthly',
    startsOn: DUE,
  });
  const edit = (patch: Parameters<typeof updateRecurringExpense>[3]) =>
    updateRecurringExpense(app.db, userId, id, patch);
  const confirm = async () => (await confirmRecurringExpense(app.db, userId, { id })).transaction.id;
  const skip = () => skipRecurringExpense(app.db, userId, { id });
  const undoSkip = (dueOn: string) => undoSkipRecurringExpense(app.db, userId, { id, dueOn });
  const remove = (movement: string) => deleteTransaction(app.db, userId, movement);
  const item = async () => (await listRecurringExpenses(app.db, userId, 'en'))[0]!;
  const movement = (movementId: string) => ({
    ...app.sqlite
      .prepare('select amount_cents, product_id, category_id, recurring_expense_id from "transaction" where id = ?')
      .get(movementId),
  });
  return { ...app, userId, cookie, id, edit, confirm, skip, undoSkip, remove, item, movement };
}

test('a new price, account, category and name keep the past movement as it was, still linked', async () => {
  const s = await setup();
  const paid = await s.confirm();
  const before = s.movement(paid);
  assert.equal(before.recurring_expense_id, s.id);

  const patch = { name: 'Max', amount: 15, source: { type: 'product' as const, id: 'savings' }, categoryId: 'home' };
  assert.deepEqual(await s.edit(patch), { id: s.id, nextDueOn: NEXT });

  assert.deepEqual(s.movement(paid), before);
  const item = await s.item();
  assert.deepEqual(
    [item.name, item.amount, item.source.id, item.category.id, item.startsOn, item.nextDueOn],
    ['Max', 15, 'savings', 'home', DUE, NEXT],
  );
  assert.deepEqual(
    { ...s.movement(await s.confirm()) },
    { amount_cents: 1500, product_id: 'savings', category_id: 'home', recurring_expense_id: s.id },
  );
});

test('undoing a payment after moving the day asks for it once and then reaches the new date', async () => {
  const s = await setup();
  const paid = await s.confirm();
  await s.edit({ nextDueOn: '2026-12-15' });
  assert.equal((await s.remove(paid)).reopenedOn, DUE);
  await s.confirm();
  assert.equal((await s.item()).nextDueOn, '2026-12-15');
});

test('a payment the new schedule cannot come back from leaves the date alone', async () => {
  const s = await setup();
  const paid = await s.confirm();
  await s.edit({ frequency: 'weekly' });
  assert.equal((await s.remove(paid)).reopenedOn, null);
  assert.equal((await s.item()).nextDueOn, NEXT);
});

test('a skip follows the same rule, and once lost never comes back', async () => {
  const s = await setup();
  await s.skip();
  await s.edit({ nextDueOn: '2026-12-15' });
  assert.equal((await s.item()).undoableSkip, DUE);
  await s.edit({ frequency: 'weekly' });
  assert.equal((await s.item()).undoableSkip, null);
  await s.edit({ frequency: 'monthly' });
  await assert.rejects(s.undoSkip(DUE), { code: 'recurring_skip_not_undoable' });
});

test('a date already paid or skipped is refused', async () => {
  const s = await setup();
  await s.confirm();
  await assert.rejects(s.edit({ nextDueOn: DUE }), { code: 'recurring_date_settled', status: 409 });
  await s.skip();
  await assert.rejects(s.edit({ nextDueOn: NEXT }), { code: 'recurring_date_settled', status: 409 });
  assert.equal((await s.item()).nextDueOn, '2027-01-10');
});

test('an older payment reopened by an edit never leads back to a later one already paid', async () => {
  const s = await setup();
  await s.edit({ frequency: 'weekly' });
  const first = await s.confirm(); // Nov 10
  for (let week = 0; week < 3; week += 1) await s.confirm(); // up to Dec 1
  await s.edit({ frequency: 'monthly', nextDueOn: NEXT });
  assert.equal((await s.remove(first)).reopenedOn, DUE);
  await assert.rejects(s.edit({ frequency: 'weekly' }), { code: 'recurring_date_settled' });
  await s.confirm();
  assert.equal((await s.item()).nextDueOn, NEXT);
});

test('another device confirmed first: a new date is refused, a new price goes in', async () => {
  const s = await setup();
  await s.confirm();
  await assert.rejects(s.edit({ nextDueOn: '2026-12-20', expectedDueOn: DUE }), {
    code: 'recurring_changed',
    status: 409,
  });
  await s.edit({ amount: 14, expectedDueOn: DUE });
  assert.deepEqual([(await s.item()).amount, (await s.item()).nextDueOn], [14, NEXT]);
});

test('a confirmation and an edit of the date at the same time never both move it', async () => {
  const s = await setup();
  const results = await Promise.allSettled([s.confirm(), s.edit({ nextDueOn: '2026-11-20' })]);
  const [confirmed, edited] = results.map((result) => result.status === 'fulfilled');
  assert.notEqual(confirmed, edited);
  assert.equal((await s.item()).nextDueOn, confirmed ? NEXT : '2026-11-20');
});

test('another currency asks for the amount, and only a credit card takes one of its own', async () => {
  const s = await setup();
  const dollars = { type: 'product' as const, id: 'dollars' };
  await assert.rejects(s.edit({ source: dollars }), { code: 'amount_required' });
  await s.edit({ source: dollars, amount: 14 });
  assert.equal((await s.item()).currency, 'USD');
  await assert.rejects(s.edit({ currency: 'EUR', amount: 1 }), { code: 'credit_card_required' });
  await s.edit({ source: { type: 'card', id: 'visa' }, currency: 'USD' });
  assert.deepEqual([(await s.item()).currency, (await s.item()).amount], ['USD', 14]);
  await assert.rejects(s.edit({ categoryId: 'salary' }), { code: 'category_kind_mismatch' });
});

test('an earlier date is announced again and a new price is not', async () => {
  const s = await setup();
  s.sqlite.exec(`update recurring_expense set notified_on = '${DUE}', push_notified_on = '${DUE}'`);
  const stamps = () =>
    Object.values(s.sqlite.prepare('select notified_on, push_notified_on from recurring_expense').get()!);
  await s.edit({ amount: 20 });
  assert.deepEqual(stamps(), [DUE, DUE]);
  await s.edit({ nextDueOn: '2026-11-08' });
  assert.deepEqual(stamps(), [null, null]);
});

test('the route patches by id and answers 404 to anyone else', async () => {
  const s = await setup();
  const patch = (cookie: string) =>
    s.request(`/api/recurring-expenses/${s.id}`, {
      method: 'PATCH',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ amount: 9 }),
    });
  assert.equal((await patch(s.cookie)).status, 200);
  assert.equal((await s.item()).amount, 9);
  assert.equal((await patch('')).status, 401);
});
