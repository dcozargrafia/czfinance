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

// S2: when the bank brings the legs of a transfer that settles a recurring transfer, the inbox
// recognises it — the user still accepts the pair, and the recurring row moves to its next date.

/** Ana with a checking account in one bank and a savings account in another, both in EUR. */
async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-checking', 'EUR');
  seedProduct(app.sqlite, ana.userId, 'product-savings', 'EUR');
  // A third account no link points at: a destination the pair never reached.
  seedProduct(app.sqlite, ana.userId, 'product-other', 'EUR');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-openbank', aspspName: 'Openbank' }, [
    { hash: 'hash-openbank', uid: 'link-openbank', productId: 'product-checking' },
  ]);
  seedConsent(app.sqlite, ana.userId, { id: 'connection-caixabank', aspspName: 'CaixaBank' }, [
    { hash: 'hash-caixabank', uid: 'link-caixabank', productId: 'product-savings' },
  ]);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

type Scenario = Awaited<ReturnType<typeof user>>;

/** One monthly row moving 200.00 EUR from checking into savings, due on `startsOn`. */
const schedule = (startsOn: string, overrides: { amountCents?: number; toId?: string } = {}) => ({
  name: 'To savings',
  amountCents: overrides.amountCents ?? 20000,
  currency: 'EUR',
  from: { type: 'product' as const, id: 'product-checking' },
  to: { type: 'product' as const, id: overrides.toId ?? 'product-savings' },
  frequency: 'monthly' as const,
  startsOn,
});

const dueOn = (sqlite: DatabaseSync, id: string) =>
  (sqlite.prepare('select next_due_on from recurring_transfer where id = ?').get(id) as { next_due_on: string })
    .next_due_on;

const stampedWith = (sqlite: DatabaseSync, transferId: string) =>
  (
    sqlite.prepare('select recurring_transfer_id from transfer where id = ?').get(transferId) as {
      recurring_transfer_id: string | null;
    }
  ).recurring_transfer_id;

/** The expense half on the checking account and the income half on savings, one day later. */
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

/** Every line the recognition logged on its best-effort path. */
function spyErrors(t: TestContext) {
  const original = console.error;
  const lines: string[] = [];
  console.error = (...args: unknown[]) => {
    lines.push(args.map((arg) => String(arg)).join(' '));
  };
  t.after(() => {
    console.error = original;
  });
  return lines;
}

test('a pair that settles a due recurring transfer advances it and stamps the transfer (S2)', async () => {
  const scenario = await user();
  const recurring = await createRecurringTransfer(scenario.db, scenario.userId, schedule('2026-11-20'));
  assert.equal(dueOn(scenario.sqlite, recurring.id), '2026-11-20');

  const { transferId } = await acceptPair(scenario, pairOf(scenario));

  // One monthly row still exists: the pair moved its due date, it never wrote a second row.
  assert.equal(dueOn(scenario.sqlite, recurring.id), '2026-12-20');
  assert.equal((scenario.sqlite.prepare('select count(*) as n from recurring_transfer').get() as { n: number }).n, 1);
  // The transfer stays the one the pair booked; the recognition only says which due date it settled.
  assert.equal(transferRows(scenario.sqlite).length, 1);
  assert.equal(stampedWith(scenario.sqlite, transferId), recurring.id);
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => row.status),
    ['accepted', 'accepted'],
  );
});

test('a pair that settles nothing leaves the recurring transfer pending and the transfer unstamped (S2)', async (t) => {
  const cases: { reason: string; schedule: ReturnType<typeof schedule> }[] = [
    { reason: 'another amount', schedule: schedule('2026-11-20', { amountCents: 21000 }) },
    { reason: 'another destination', schedule: schedule('2026-11-20', { toId: 'product-other' }) },
    // The pair is booked on 2026-11-20; this due date is five days away, past the window.
    { reason: 'a due date outside the window', schedule: schedule('2026-11-25') },
  ];

  for (const { reason, schedule: row } of cases) {
    const scenario = await user();
    const recurring = await createRecurringTransfer(scenario.db, scenario.userId, row);

    const { transferId } = await acceptPair(scenario, pairOf(scenario));

    t.diagnostic(reason);
    assert.equal(dueOn(scenario.sqlite, recurring.id), row.startsOn, reason);
    assert.equal(transferRows(scenario.sqlite).length, 1, reason);
    assert.equal(stampedWith(scenario.sqlite, transferId), null, reason);
    assert.deepEqual(
      syncRows(scenario.sqlite).map((status) => status.status),
      ['accepted', 'accepted'],
      reason,
    );
  }
});

test('a single row converted into a transfer advances the recurring transfer the same way (S2)', async () => {
  const scenario = await user();
  const recurring = await createRecurringTransfer(scenario.db, scenario.userId, schedule('2026-11-20'));
  const rowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
    amountCents: 20000,
    bookedOn: '2026-11-19',
  });

  const res = await scenario.request(
    '/api/bank-sync/inbox/accept-transfer',
    stored(scenario.cookie, { rowId, otherSide: { type: 'product', id: 'product-savings' } }),
  );
  assert.equal(res.status, 200);
  const { transferId } = (await res.json()) as { transferId: string };

  assert.equal(dueOn(scenario.sqlite, recurring.id), '2026-12-20');
  assert.equal(stampedWith(scenario.sqlite, transferId), recurring.id);
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => row.status),
    ['accepted'],
  );
});

test('a recognition that fails is logged and never fails the accept (S2)', async (t) => {
  const scenario = await user();
  const logged = spyErrors(t);
  const recurring = await createRecurringTransfer(scenario.db, scenario.userId, schedule('2026-11-20'));
  // The due date is being moved by someone else (a manual confirm), so the guarded advance loses.
  scenario.sqlite.exec(`
    CREATE TRIGGER reject_advance BEFORE UPDATE ON recurring_transfer
    BEGIN SELECT RAISE(ABORT, 'advance raced'); END
  `);

  const { transferId } = await acceptPair(scenario, pairOf(scenario));

  // The user's accept still booked its transfer and marked both rows.
  assert.equal(transferRows(scenario.sqlite).length, 1);
  assert.deepEqual(
    syncRows(scenario.sqlite).map((row) => row.status),
    ['accepted', 'accepted'],
  );
  assert.equal(dueOn(scenario.sqlite, recurring.id), '2026-11-20');
  assert.equal(stampedWith(scenario.sqlite, transferId), null);
  assert.ok(
    logged.some((line) => line.includes('recurring_transfer_recognition_failed')),
    `the failure is logged, not swallowed: ${logged.join('\n')}`,
  );
});
