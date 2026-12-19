import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, TIMEZONE, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { listCardCycles } = await import('./list-card-cycles.ts');

test('card cycles group charges and payments at each card’s own local cutoffs', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    UPDATE card SET statement_day = 30, due_day = 20 WHERE id = 'card-1';
    INSERT INTO card (id, user_id, product_id, kind, name, statement_day, due_day, created_at) VALUES
      ('card-2', 'user-1', 'product-1', 'credit', 'Second', 9, 25, 1),
      ('no-cut', 'user-1', 'product-1', 'credit', 'No cut', NULL, NULL, 1);
    INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at) VALUES
      ('new', 'user-1', 'card-1', '2026-09-30', '2026-10-20', 1000, 1),
      ('old', 'user-1', 'card-1', '2026-08-31', '2026-09-20', 9000, 2),
      ('second', 'user-1', 'card-2', '2026-09-09', '2026-09-25', 100, 1);
  `);
  const charge = sqlite.prepare(`
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, primary_amount_cents,
      card_id, category_id, occurred_at, created_at)
    VALUES (?, 'user-1', ?, 100, ?, ?, ?, 'category-1', ?, 1)
  `);
  const firstCut = Date.parse('2026-10-01T05:00:00Z');
  const secondCut = Date.parse('2026-10-10T05:00:00Z');
  charge.run('before', 'expense', 'COP', null, 'card-1', firstCut - 1);
  charge.run('at', 'expense', 'COP', null, 'card-1', firstCut);
  charge.run('converted', 'expense', 'USD', 300, 'card-1', firstCut);
  charge.run('wrong-currency', 'expense', 'USD', null, 'card-1', firstCut);
  charge.run('income', 'income', 'COP', null, 'card-1', firstCut);
  charge.run('before-second', 'expense', 'COP', null, 'card-2', secondCut - 1);
  charge.run('at-second', 'expense', 'COP', null, 'card-2', secondCut);
  charge.run('no-cut', 'expense', 'COP', null, 'no-cut', secondCut);

  const payment = sqlite.prepare(`
    INSERT INTO transfer (id, user_id, from_product_id, to_card_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, sent_at, received_at, created_at)
    VALUES (?, 'user-1', 'product-1', ?, 150, 'COP', 200, ?, ?, ?, 1)
  `);
  payment.run('before', 'card-1', 'COP', firstCut - 1, firstCut - 1);
  payment.run('at', 'card-1', 'COP', firstCut - 1, firstCut);
  payment.run('later', 'card-1', 'COP', firstCut, firstCut + 1);
  payment.run('wrong-currency', 'card-1', 'USD', firstCut, firstCut);
  payment.run('in-transit', 'card-1', 'COP', firstCut, null);
  payment.run('second', 'card-2', 'COP', firstCut, firstCut);

  const prepare = mock.method(d1, 'prepare');
  const cycles = await listCardCycles(createDb(d1), USER_ID, '2026-10-15', TIMEZONE, new Date('2026-10-15T13:00:00Z'));
  assert.deepEqual(
    cycles
      .map(({ id, lastCutOn, cycleChargesCents, statement, statementMissing }) => ({
        id,
        lastCutOn,
        cycleChargesCents,
        statement,
        statementMissing,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    [
      {
        id: 'card-1',
        lastCutOn: '2026-09-30',
        cycleChargesCents: 400,
        statementMissing: false,
        statement: {
          closedOn: '2026-09-30',
          dueOn: '2026-10-20',
          paymentCents: 1000,
          paidCents: 400,
          remainingCents: 600,
        },
      },
      {
        id: 'card-2',
        lastCutOn: '2026-10-09',
        cycleChargesCents: 100,
        statementMissing: true,
        statement: {
          closedOn: '2026-09-09',
          dueOn: '2026-09-25',
          paymentCents: 100,
          paidCents: 200,
          remainingCents: 0,
        },
      },
      { id: 'no-cut', lastCutOn: null, cycleChargesCents: 0, statement: null, statementMissing: false },
    ],
  );
  assert.equal(prepare.mock.callCount(), 3);
});

test('card cycles still count an excluded charge as debt', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    UPDATE card SET statement_day = 30, due_day = 20 WHERE id = 'card-1';
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, card_id, category_id, excluded, occurred_at, created_at)
    VALUES ('charge', 'user-1', 'expense', 500, 'COP', 'card-1', 'category-1', 1, ${Date.parse('2026-10-10T12:00:00Z')}, 1);
  `);

  const [cycle] = await listCardCycles(createDb(d1), USER_ID, '2026-10-15', TIMEZONE, new Date('2026-10-15T13:00:00Z'));

  assert.equal(cycle?.cycleChargesCents, 500);
});

test('card cycles exclude later receipts and statements that have not closed', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  const now = new Date('2026-10-15T13:00:00Z');
  const instant = now.getTime();
  sqlite.exec(`
    INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at) VALUES
      ('closed', 'user-1', 'card-1', '2026-10-14', '2026-11-01', 1000, 1),
      ('future', 'user-1', 'card-1', '2026-10-16', '2026-11-02', 2000, 1);
    INSERT INTO transfer (id, user_id, from_product_id, to_card_id, sent_amount_cents, sent_currency,
      received_amount_cents, received_currency, sent_at, received_at, created_at) VALUES
      ('now', 'user-1', 'product-1', 'card-1', 200, 'COP', 200, 'COP', ${instant}, ${instant}, 1),
      ('later', 'user-1', 'product-1', 'card-1', 300, 'COP', 300, 'COP', ${instant}, ${instant + 1}, 1);
  `);
  const db = createDb(d1);

  const [cycle] = await listCardCycles(db, USER_ID, '2026-10-15', TIMEZONE, now);
  assert.equal(cycle?.statement?.closedOn, '2026-10-14');
  assert.equal(cycle?.statement?.paidCents, 200);

  const [closeDay] = await listCardCycles(db, USER_ID, '2026-10-16', TIMEZONE, new Date('2026-10-16T13:00:00Z'));
  assert.equal(closeDay?.statement?.closedOn, '2026-10-16');
});
