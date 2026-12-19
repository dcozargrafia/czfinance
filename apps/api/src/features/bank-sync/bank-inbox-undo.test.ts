import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import {
  seedConsent,
  seedProduct,
  seedSettings,
  seedSyncRow,
  stored,
  syncRows,
  transferRows,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

const { createRecurringTransfer } = await import('../recurring-transfers/create-recurring-transfer.ts');
const { confirmRecurringTransfer } = await import('../recurring-transfers/confirm-recurring-transfer.ts');

// S2, undo: a transfer the inbox recognised settled one due date of a recurring transfer. Undoing it
// must put that date back in "Por confirmar", and must never rewind a date the user already moved
// with a later confirm or skip.

/** Ana with a checking account in one bank and a savings account in another, both in EUR. */
async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-checking', 'EUR');
  seedProduct(app.sqlite, ana.userId, 'product-savings', 'EUR');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-openbank', aspspName: 'Openbank' }, [
    { hash: 'hash-openbank', uid: 'link-openbank', productId: 'product-checking' },
  ]);
  seedConsent(app.sqlite, ana.userId, { id: 'connection-caixabank', aspspName: 'CaixaBank' }, [
    { hash: 'hash-caixabank', uid: 'link-caixabank', productId: 'product-savings' },
  ]);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

type Scenario = Awaited<ReturnType<typeof user>>;

/** One monthly row moving 200.00 EUR from checking into savings, first due on `startsOn`. */
const schedule = (startsOn: string) => ({
  name: 'To savings',
  amountCents: 20000,
  currency: 'EUR',
  from: { type: 'product' as const, id: 'product-checking' },
  to: { type: 'product' as const, id: 'product-savings' },
  frequency: 'monthly' as const,
  startsOn,
});

const dueOn = (sqlite: DatabaseSync, id: string) =>
  (sqlite.prepare('select next_due_on from recurring_transfer where id = ?').get(id) as { next_due_on: string })
    .next_due_on;

/** The two legs of one transfer between the two accounts, both booked on 2026-11-20/21. */
const pairOf = (scenario: Scenario) => ({
  expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
    amountCents: 20000,
    bookedOn: '2026-11-20',
  }),
  incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-caixabank',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 20000,
    bookedOn: '2026-11-21',
  }),
});

async function acceptPair(scenario: Scenario, ids: { expenseRowId: string; incomeRowId: string }) {
  const res = await scenario.request('/api/bank-sync/inbox/accept-pair', stored(scenario.cookie, ids));
  assert.equal(res.status, 200);
  return (await res.json()) as { transferId: string };
}

const undo = (scenario: Scenario, transferId: string) =>
  scenario.request(`/api/bank-sync/inbox/transfer/${transferId}/undo`, {
    method: 'POST',
    headers: { cookie: scenario.cookie },
  });

/** Every line the undo logged about a due date it left alone. */
function spyLogs(t: TestContext) {
  const original = console.log;
  const lines: string[] = [];
  console.log = (...args: unknown[]) => {
    lines.push(args.map((arg) => String(arg)).join(' '));
  };
  t.after(() => {
    console.log = original;
  });
  return lines;
}

test('undoing a recognised accept puts the due date its transfer paid back in the queue (S2)', async () => {
  const scenario = await user();
  const recurring = await createRecurringTransfer(scenario.db, scenario.userId, schedule('2026-11-20'));
  const { transferId } = await acceptPair(scenario, pairOf(scenario));
  assert.equal(dueOn(scenario.sqlite, recurring.id), '2026-12-20', 'the recognition moved it forward');

  const res = await undo(scenario, transferId);
  assert.equal(res.status, 200);

  // The transfer is gone and the due date it paid waits to be confirmed again, so no cycle disappears.
  assert.deepEqual(transferRows(scenario.sqlite), []);
  assert.equal(dueOn(scenario.sqlite, recurring.id), '2026-11-20');
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => row.status),
    ['pending', 'pending'],
  );
});

test('undoing after the user confirmed the next date keeps the newer due date (S2)', async (t) => {
  const scenario = await user();
  const logged = spyLogs(t);
  const recurring = await createRecurringTransfer(scenario.db, scenario.userId, schedule('2026-11-20'));
  const { transferId } = await acceptPair(scenario, pairOf(scenario));
  assert.equal(dueOn(scenario.sqlite, recurring.id), '2026-12-20');

  // The user confirms the NEXT date by hand before undoing the first one.
  await confirmRecurringTransfer(scenario.db, scenario.userId, { id: recurring.id });
  assert.equal(dueOn(scenario.sqlite, recurring.id), '2027-01-20');

  const res = await undo(scenario, transferId);
  assert.equal(res.status, 200);

  // The undo removes its transfer but never rewinds a date the user already moved.
  assert.equal(dueOn(scenario.sqlite, recurring.id), '2027-01-20');
  assert.equal(transferRows(scenario.sqlite).length, 1, 'the confirmed transfer stays in the ledger');
  assert.ok(
    logged.some((line) => line.includes('recurring_transfer_undo_due_kept')),
    `leaving the date alone is logged: ${logged.join('\n')}`,
  );
});

test('undoing a transfer the inbox never recognised leaves the schedule exactly where it was (S2)', async () => {
  const scenario = await user();
  // Five days away from the day the bank booked it: past the window, so nothing was recognised.
  const recurring = await createRecurringTransfer(scenario.db, scenario.userId, schedule('2026-11-25'));
  const { transferId } = await acceptPair(scenario, pairOf(scenario));

  const res = await undo(scenario, transferId);
  assert.equal(res.status, 200);

  assert.equal(dueOn(scenario.sqlite, recurring.id), '2026-11-25');
  assert.deepEqual(transferRows(scenario.sqlite), []);
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => row.status),
    ['pending', 'pending'],
  );
});
