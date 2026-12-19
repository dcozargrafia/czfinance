import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, TIMEZONE, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';
import type { PushKind } from '../push/push-copy.ts';
import type { PushEffects } from '../push/send-push.ts';

const { createDb } = await import('../../db.ts');
const { startOfDayIn } = await import('../../shared/day-range.ts');
const { todayIn } = await import('../../shared/dates.ts');
const { createRecurringTransfer } = await import('./create-recurring-transfer.ts');
const { confirmRecurringTransfer, skipRecurringTransfer } = await import('./confirm-recurring-transfer.ts');

const OTHER_USER_ID = 'user-2';

function spyEffects() {
  const notified: PushKind[] = [];
  const effects: PushEffects = {
    notify: (kind) => {
      notified.push(kind);
    },
    checkBudgets: () => {},
  };
  return { notified, effects };
}

/** A checking account in one bank, a savings account in it, another savings account in another bank. */
function setup(t: TestContext) {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-2', '${USER_ID}', 'Other bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('account-2', '${USER_ID}', 'bank-2', 'Savings', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES
      ('savings-1', '${USER_ID}', 'account-1', 'savings', 'Savings', 'COP', 1),
      ('savings-2', '${USER_ID}', 'account-2', 'savings', 'Savings elsewhere', 'COP', 1);
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
    VALUES ('${OTHER_USER_ID}', 'Beto', 'beto@example.com', 1, 1, 1);
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-3', '${OTHER_USER_ID}', 'Their bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('account-3', '${OTHER_USER_ID}', 'bank-3', 'Theirs', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('product-2', '${OTHER_USER_ID}', 'account-3', 'checking', 'Theirs', 'COP', 1);
    INSERT INTO recurring_transfer
      (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('theirs', '${OTHER_USER_ID}', 'Their transfer', 100, 'COP', 'product-2', 'product-2', 'monthly', '2026-01-01', '2026-02-01', 1, 1);
  `);
  return { sqlite, db: createDb(d1) };
}

/** One monthly row moving 2000 COP from the checking account into savings, due on `startsOn`. */
const schedule = (startsOn: string, toId = 'savings-1') => ({
  name: 'To savings',
  amountCents: 200_000,
  currency: 'COP',
  from: { type: 'product' as const, id: 'product-1' },
  to: { type: 'product' as const, id: toId },
  frequency: 'monthly' as const,
  startsOn,
});

type Sqlite = ReturnType<typeof openTestDb>['sqlite'];

const transferCount = (sqlite: Sqlite) =>
  (sqlite.prepare('SELECT count(*) AS n FROM transfer').get() as { n: number }).n;

const recurringRow = (sqlite: Sqlite, id: string) =>
  sqlite.prepare('SELECT amount_cents, next_due_on FROM recurring_transfer WHERE id = ?').get(id) as {
    amount_cents: number;
    next_due_on: string;
  };

/** The instant the user's today starts: what a confirmation booked by hand is settled at. */
const todayStart = () => startOfDayIn(TIMEZONE, todayIn(TIMEZONE)).getTime();

/** Every message on the way down: drizzle wraps a failed statement around the driver's own error. */
const causeMessages = (error: unknown) => {
  const messages: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    messages.push(current.message);
    current = current.cause;
  }
  return messages.join('\n');
};

test('confirming books one transfer with the edited amount and leaves the row default alone', async (t) => {
  const { sqlite, db } = setup(t);
  const { notified, effects } = spyEffects();
  const created = await createRecurringTransfer(db, USER_ID, schedule('2026-03-10'));

  const result = await confirmRecurringTransfer(db, USER_ID, { id: created.id, amountCents: 150_000 }, effects);

  const rows = sqlite.prepare('SELECT * FROM transfer WHERE user_id = ?').all(USER_ID) as Record<string, unknown>[];
  assert.equal(rows.length, 1);
  const [transfer] = rows;
  assert.equal(transfer?.id, result.transferId);
  assert.equal(transfer?.from_product_id, 'product-1');
  assert.equal(transfer?.to_product_id, 'savings-1');
  assert.equal(transfer?.to_cash_wallet_id, null);
  assert.equal(transfer?.to_card_id, null);
  assert.equal(transfer?.sent_amount_cents, 150_000);
  assert.equal(transfer?.received_amount_cents, 150_000);
  assert.equal(transfer?.sent_currency, 'COP');
  assert.equal(transfer?.received_currency, 'COP');
  assert.equal(transfer?.recurring_transfer_id, created.id);
  assert.equal(transfer?.sent_at, todayStart());
  // The same bank: the money never left it, so it arrived at the same instant it was sent.
  assert.equal(transfer?.received_at, todayStart());

  assert.equal(result.nextDueOn, '2026-04-10');
  const row = recurringRow(sqlite, created.id);
  assert.equal(row.next_due_on, '2026-04-10');
  assert.equal(row.amount_cents, 200_000);
  assert.deepEqual(notified, ['transfer']);
});

test('a confirmation between two banks stays in transit until it arrives', async (t) => {
  const { sqlite, db } = setup(t);
  const created = await createRecurringTransfer(db, USER_ID, schedule('2026-03-10', 'savings-2'));

  await confirmRecurringTransfer(db, USER_ID, { id: created.id });

  const transfer = sqlite.prepare('SELECT * FROM transfer WHERE user_id = ?').get(USER_ID) as Record<string, unknown>;
  // The origin's default: the row's own amount, in cents.
  assert.equal(transfer.sent_amount_cents, 200_000);
  assert.equal(transfer.received_amount_cents, 200_000);
  assert.equal(transfer.sent_at, todayStart());
  assert.equal(transfer.received_at, null);
});

test('a second confirm on the same due date answers 409 and writes nothing more', async (t) => {
  const { sqlite, db } = setup(t);
  const created = await createRecurringTransfer(db, USER_ID, schedule('2026-03-10'));

  const results = await Promise.allSettled([
    confirmRecurringTransfer(db, USER_ID, { id: created.id }),
    confirmRecurringTransfer(db, USER_ID, { id: created.id }),
  ]);

  assert.deepEqual(
    results.map((result) => result.status),
    ['fulfilled', 'rejected'],
  );
  const rejected = (results[1] as PromiseRejectedResult).reason as { code: string; status: number };
  assert.equal(rejected.code, 'recurring_transfer_already_confirmed');
  assert.equal(rejected.status, 409);
  assert.equal(transferCount(sqlite), 1);
  // Advanced exactly once, by the confirmation that counted.
  assert.equal(recurringRow(sqlite, created.id).next_due_on, '2026-04-10');
});

test('a failing transfer write rolls the due date back', async (t) => {
  const { sqlite, db } = setup(t);
  const created = await createRecurringTransfer(db, USER_ID, schedule('2026-03-10'));
  sqlite.exec(`
    CREATE TRIGGER reject_transfer BEFORE INSERT ON transfer
    BEGIN SELECT RAISE(ABORT, 'transfer write failed'); END
  `);

  const error = await confirmRecurringTransfer(db, USER_ID, { id: created.id }).catch((reason: unknown) => reason);
  assert.match(causeMessages(error), /transfer write failed/);

  assert.equal(transferCount(sqlite), 0);
  // The bill waits to be confirmed again instead of silently skipping a month.
  assert.equal(recurringRow(sqlite, created.id).next_due_on, '2026-03-10');
});

test('skipping advances the due date and writes no transfer', async (t) => {
  const { sqlite, db } = setup(t);
  const created = await createRecurringTransfer(db, USER_ID, schedule('2026-03-10'));

  const result = await skipRecurringTransfer(db, USER_ID, { id: created.id });

  assert.equal(result.nextDueOn, '2026-04-10');
  assert.equal(transferCount(sqlite), 0);
  assert.equal(recurringRow(sqlite, created.id).next_due_on, '2026-04-10');
});

test("another user's recurring transfer is not found and nothing is written", async (t) => {
  const { sqlite, db } = setup(t);

  await assert.rejects(confirmRecurringTransfer(db, USER_ID, { id: 'theirs' }), {
    code: 'recurring_transfer_not_found',
    status: 404,
  });
  await assert.rejects(skipRecurringTransfer(db, USER_ID, { id: 'theirs' }), {
    code: 'recurring_transfer_not_found',
    status: 404,
  });

  assert.equal(transferCount(sqlite), 0);
  assert.equal(recurringRow(sqlite, 'theirs').next_due_on, '2026-02-01');
});
