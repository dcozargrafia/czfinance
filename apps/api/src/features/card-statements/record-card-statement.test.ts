import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { recordCardStatement } = await import('./record-card-statement.ts');

test('recording a statement reads the owned card only once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-15T13:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const prepare = mock.method(d1, 'prepare');

  const statement = await recordCardStatement(createDb(d1), USER_ID, {
    cardId: 'card-1',
    closedOn: '2026-09-30',
    dueOn: '2026-10-20',
    payment: 150,
  });

  assert.equal(statement.currency, 'COP');
  assert.equal(statement.payment, 150);
  // The guard of closed accounts names the table too, inside the write's own batch: it is not a read of the card.
  const reads = prepare.mock.calls.filter(
    ({ arguments: [sql] }) => sql.includes('from "card"') && !sql.includes('source_closed'),
  );
  assert.equal(reads.length, 1);
});

test("a statement cannot close after today in the user's timezone", async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-16T02:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const db = createDb(d1);
  const input = { cardId: 'card-1', closedOn: '2026-10-16', dueOn: '2026-10-20', payment: 150 };

  await assert.rejects(recordCardStatement(db, USER_ID, input), { code: 'invalid_input', status: 400 });
  const closed = await recordCardStatement(db, USER_ID, { ...input, closedOn: '2026-10-15' });
  assert.equal(closed.closedOn, '2026-10-15');
});
