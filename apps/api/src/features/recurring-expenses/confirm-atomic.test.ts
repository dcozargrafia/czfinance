import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { stored } from '../../test/bank-sync-provider.ts';
import { vapidConfig } from '../../test/push-provider.ts';
import { beforeNextBatch, codeOf, openLedger, OTHER, PRODUCT, USER_ID } from '../closing/closing.fixture.ts';

const { createRecurringTransfer } = await import('../recurring-transfers/create-recurring-transfer.ts');
const { confirmRecurringTransfer } = await import('../recurring-transfers/confirm-recurring-transfer.ts');
const { deleteTransaction } = await import('../transactions/delete-transaction.ts');
const { deleteTransfer } = await import('../transfers/delete-transfer.ts');
const { createRecurringExpense } = await import('./create-recurring-expense.ts');
const { confirmRecurringExpense } = await import('./confirm-recurring-expense.ts');

// #245: a confirmation records the movement and moves the date, or does neither.

const DUE = '2026-03-10';
const NEXT = '2026-04-10';

/** The two confirmations, told apart only by their names. */
const KINDS = {
  expense: {
    schedule: 'recurring_expense',
    movement: 'transaction',
    already: 'recurring_already_confirmed',
    missing: 'recurring_not_found',
  },
  transfer: {
    schedule: 'recurring_transfer',
    movement: 'transfer',
    already: 'recurring_transfer_already_confirmed',
    missing: 'recurring_transfer_not_found',
  },
} as const;
type Kind = keyof typeof KINDS;

async function setup(t: TestContext, kind: Kind) {
  const ledger = openLedger();
  t.after(() => ledger.sqlite.close());
  const { db, sqlite } = ledger;
  const { schedule, movement } = KINDS[kind];
  const { id } =
    kind === 'expense'
      ? await createRecurringExpense(db, USER_ID, {
          name: 'Internet',
          amount: 50,
          source: PRODUCT,
          categoryId: 'category-1',
          frequency: 'monthly',
          startsOn: DUE,
        })
      : await createRecurringTransfer(db, USER_ID, {
          name: 'To savings',
          amountCents: 5000,
          currency: 'COP',
          from: PRODUCT,
          to: OTHER,
          frequency: 'monthly',
          startsOn: DUE,
        });
  /** Confirms it and gives back the id of what it recorded. */
  const confirm = async () =>
    kind === 'expense'
      ? (await confirmRecurringExpense(db, USER_ID, { id })).transaction.id
      : (await confirmRecurringTransfer(db, USER_ID, { id })).transferId;
  const undo = (recorded: string) =>
    kind === 'expense' ? deleteTransaction(db, USER_ID, recorded) : deleteTransfer(db, USER_ID, recorded);
  const dueOn = () => sqlite.prepare(`SELECT next_due_on AS due FROM ${schedule}`).get()?.due;
  return { ...ledger, id, confirm, undo, dueOn, recorded: () => ledger.count(movement) };
}

for (const kind of ['expense', 'transfer'] as const) {
  const { schedule, movement, already, missing } = KINDS[kind];

  // After the first failure the database refuses to give the date back too, as when it is down.
  const failures = {
    'moving the date': `BEFORE UPDATE ON ${schedule}`,
    'recording the movement': `BEFORE INSERT ON "${movement}"`,
    'ending the write': `AFTER INSERT ON "${movement}"`,
  };
  for (const [step, event] of Object.entries(failures))
    test(`${kind}: a failure ${step} leaves the date and the movements as they were`, async (t) => {
      const s = await setup(t, kind);
      s.sqlite.exec(`
        CREATE TRIGGER broken ${event} BEGIN SELECT RAISE(ABORT, 'database down'); END;
        CREATE TRIGGER still_broken BEFORE UPDATE ON ${schedule} WHEN new.next_due_on < old.next_due_on
        BEGIN SELECT RAISE(ABORT, 'database down'); END;
      `);
      await assert.rejects(s.confirm());
      assert.equal(s.dueOn(), DUE);
      assert.equal(s.recorded(), 0);

      s.sqlite.exec('DROP TRIGGER broken; DROP TRIGGER still_broken;');
      await s.confirm();
      assert.equal(s.dueOn(), NEXT);
      assert.equal(s.recorded(), 1);
    });

  test(`${kind}: confirming twice at once records one movement and answers 409`, async (t) => {
    const s = await setup(t, kind);
    const results = await Promise.allSettled([s.confirm(), s.confirm()]);
    assert.deepEqual(results.map((result) => result.status).sort(), ['fulfilled', 'rejected']);
    const { reason } = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    assert.deepEqual([reason.code, reason.status], [already, 409]);
    assert.equal(s.recorded(), 1);
    assert.equal(s.dueOn(), NEXT);
  });

  test(`${kind}: an account closed meanwhile answers source_closed, even when the date moved too`, async (t) => {
    const s = await setup(t, kind);
    beforeNextBatch(s.d1, () =>
      s.sqlite.exec(`
        UPDATE product SET closed_at = 1 WHERE id = '${PRODUCT.id}';
        UPDATE ${schedule} SET next_due_on = '${NEXT}';
      `),
    );
    assert.equal(await codeOf(s.confirm()), 'source_closed');
    assert.equal(s.recorded(), 0);
  });

  test(`${kind}: a definition deleted meanwhile is not found and records nothing`, async (t) => {
    const s = await setup(t, kind);
    beforeNextBatch(s.d1, () => s.sqlite.exec(`DELETE FROM ${schedule}`));
    assert.equal(await codeOf(s.confirm()), missing);
    assert.equal(s.recorded(), 0);
  });

  test(`${kind}: undoing the confirmation brings the date back`, async (t) => {
    const s = await setup(t, kind);
    await s.undo(await s.confirm());
    assert.equal(s.dueOn(), DUE);
    assert.equal(s.recorded(), 0);
  });
}

test('a push that fails does not turn a saved confirmation into an error', async (t) => {
  const { publicKey, privateKey, subject } = vapidConfig();
  const app = createTestApp({
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_SUBJECT: subject,
  });
  t.after(() => app.sqlite.close());
  const logged = t.mock.method(console, 'error', () => {});
  const { userId, cookie } = await app.signUp();
  app.sqlite.exec(`
    INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at)
      VALUES ('${userId}', 'CO', 'en', 'America/Bogota', 'COP', 1);
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank', '${userId}', 'Bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('ba', '${userId}', 'bank', 'Main', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES
      ('from', '${userId}', 'ba', 'checking', 'From', 'COP', 1), ('to', '${userId}', 'ba', 'savings', 'To', 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('bills', '${userId}', 'Bills', 'expense', 1);
  `);
  const expense = await createRecurringExpense(app.db, userId, {
    name: 'Internet',
    amount: 50,
    source: { type: 'product', id: 'from' },
    categoryId: 'bills',
    frequency: 'monthly',
    startsOn: DUE,
  });
  const transfer = await createRecurringTransfer(app.db, userId, {
    name: 'To savings',
    amountCents: 5000,
    currency: 'COP',
    from: { type: 'product', id: 'from' },
    to: { type: 'product', id: 'to' },
    frequency: 'monthly',
    startsOn: DUE,
  });
  // Every read of the devices fails, so both the notification and the budget alert do.
  app.sqlite.exec('DROP TABLE push_subscription');

  for (const path of [`recurring-expenses/${expense.id}`, `recurring-transfers/${transfer.id}`]) {
    const res = await app.request(`/api/${path}/confirm`, stored(cookie, {}));
    assert.ok(res.ok, `${path}: ${res.status} ${await res.clone().text()}`);
    assert.equal(((await res.json()) as { nextDueOn: string }).nextDueOn, NEXT);
  }
  assert.ok(logged.mock.callCount() >= 2, 'the failures are logged');
});
