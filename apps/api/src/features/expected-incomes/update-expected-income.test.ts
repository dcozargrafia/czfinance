import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { seedSettings } from '../../test/bank-sync-provider.ts';

const { createExpectedIncome } = await import('./create-expected-income.ts');
const { skipExpectedIncome } = await import('./answer-expected-income.ts');
const { listExpectedIncomes } = await import('./list-expected-incomes.ts');
const { updateExpectedIncome } = await import('./update-expected-income.ts');

async function setup(nextOn: string) {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId);
  const { id } = await createExpectedIncome(app.db, userId, {
    name: 'Salary',
    amount: 2000,
    frequency: 'monthly',
    nextOn,
  });
  const edit = (patch: Parameters<typeof updateExpectedIncome>[3]) => updateExpectedIncome(app.db, userId, id, patch);
  const item = async () => (await listExpectedIncomes(app.db, userId))[0]!;
  return { ...app, userId, cookie, id, edit, item };
}

test('a new amount keeps the day the income is counted from', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-02-10T12:00:00Z') });
  const s = await setup('2026-01-31');
  // The date the form shows, sent back untouched, is not a new date.
  await s.edit({ amount: 2100, nextOn: (await s.item()).nextOn! });
  const item = await s.item();
  assert.deepEqual([item.amount, item.anchorOn, item.nextOn], [2100, '2026-01-31', '2027-02-28']);
});

test('a new date and a new frequency count from the date on screen', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-02T12:00:00Z') });
  const s = await setup('2026-01-31');
  await s.edit({ nextOn: '2026-12-05' });
  assert.equal((await s.item()).nextOn, '2026-12-05');
  await s.edit({ frequency: 'weekly' });
  assert.equal((await s.item()).nextOn, '2026-12-05');
  await skipExpectedIncome(s.db, s.userId, s.id, {});
  assert.equal((await s.item()).nextOn, '2026-12-12');
  // The 5th is answered, so it is not asked about twice.
  await assert.rejects(s.edit({ nextOn: '2026-12-05' }), { code: 'recurring_date_settled' });
});

test('the route patches by id', async () => {
  const s = await setup('2026-01-31');
  const response = await s.request(`/api/incomes/${s.id}`, {
    method: 'PATCH',
    headers: { cookie: s.cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Payroll' }),
  });
  assert.equal(response.status, 200);
  assert.equal((await s.item()).name, 'Payroll');
});
