import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { createExpectedIncome } = await import('./create-expected-income.ts');
const { listExpectedIncomes } = await import('./list-expected-incomes.ts');

test('an expected income lists what it brings and when it next arrives', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-01T15:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`INSERT INTO user_currency (user_id, code, created_at) VALUES ('${USER_ID}', 'COP', 1)`);
  const db = createDb(d1);

  const { id } = await createExpectedIncome(db, USER_ID, {
    name: 'Salario',
    amount: 5_000_000,
    frequency: 'monthly',
    nextOn: '2026-11-05',
  });

  assert.deepEqual(await listExpectedIncomes(db, USER_ID), [
    {
      id,
      name: 'Salario',
      amount: 5_000_000,
      currency: 'COP',
      frequency: 'monthly',
      nextOn: '2026-11-05',
      anchorOn: '2026-11-05',
      undoableSkip: null,
      lastArrival: null,
    },
  ]);
});
