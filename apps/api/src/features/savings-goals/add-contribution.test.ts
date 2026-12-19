import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { AppError } = await import('../../shared/http.ts');
const { addContribution } = await import('./add-contribution.ts');

afterEach(() => mock.timers.reset());

test('contributions may be backdated or made today, but never dated after the local day', async () => {
  // It is already October 16 in UTC, but still October 15 in Bogotá.
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-16T02:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO savings_goal (id, user_id, name, target_cents, currency, active, created_at)
    VALUES ('goal-1', 'user-1', 'Car', 3000000, 'COP', 1, 1);
  `);
  const db = createDb(d1);
  const input = { goalId: 'goal-1', amount: 100 };

  await assert.rejects(
    addContribution(db, USER_ID, { ...input, contributedOn: '2026-10-16' }),
    (error) => error instanceof AppError && error.code === 'invalid_input' && error.status === 400,
  );
  assert.equal(sqlite.prepare('SELECT count(*) AS count FROM savings_contribution').get()?.count, 0);
  assert.equal((await addContribution(db, USER_ID, input)).contributedOn, '2026-10-15');
  for (const contributedOn of ['2026-10-15', '2026-10-14']) {
    assert.equal((await addContribution(db, USER_ID, { ...input, contributedOn })).contributedOn, contributedOn);
  }
});
