import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { openLedger, OTHER, PRODUCT, USER_ID } from '../closing/closing.fixture.ts';

const { adjustBalance } = await import('../balance-adjustments/adjust-balance.ts');
const { computeBalancesAt } = await import('../balances/compute-balances.ts');
const { getLedger } = await import('../balances/get-balances.ts');
const { createRecurringTransfer } = await import('../recurring-transfers/create-recurring-transfer.ts');
const { confirmRecurringTransfer } = await import('../recurring-transfers/confirm-recurring-transfer.ts');
const { importTransactions } = await import('../transactions/import-transactions.ts');
const { createRecurringExpense } = await import('./create-recurring-expense.ts');
const { confirmRecurringExpense } = await import('./confirm-recurring-expense.ts');

// #243: what is confirmed after an adjustment moves the balance, and joining a bill with its bank
// charge does not. The user is in Bogotá (UTC-5), where these instants are the same calendar day.

const TODAY = '2026-11-10';
const NINE = '2026-11-10T14:00:00.000Z';
const TEN = '2026-11-10T15:00:00.000Z';
const ELEVEN = '2026-11-10T16:00:00.000Z';

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(NINE) });
  const ledger = openLedger();
  t.after(() => ledger.sqlite.close());
  const { db, sqlite } = ledger;
  const balanceOf = async (id: string) => {
    const balances = computeBalancesAt({ ...(await getLedger(db, USER_ID)), at: new Date() });
    return balances.accounts.find((account) => account.ref.id === id)!.balanceCents / 100;
  };
  const at = (iso: string) => t.mock.timers.setTime(new Date(iso).getTime());
  const adjust = async (source: typeof PRODUCT | typeof OTHER, observedBalance: number, iso: string) => {
    at(iso);
    await adjustBalance(db, USER_ID, { source, observedBalance });
  };
  /** A bill of 50 due today, confirmed at that instant. */
  const confirmBill = async (iso: string) => {
    const { id } = await createRecurringExpense(db, USER_ID, {
      name: 'Internet',
      amount: 50,
      source: PRODUCT,
      categoryId: 'category-1',
      frequency: 'monthly',
      startsOn: TODAY,
    });
    at(iso);
    await confirmRecurringExpense(db, USER_ID, { id });
  };
  const run = (row: object, dryRun = false) =>
    importTransactions(db, USER_ID, 'en', {
      source: PRODUCT,
      dryRun,
      rows: [{ type: 'expense', amount: 50, occurredAt: TODAY, title: 'ISP 0042', ...row }],
    });
  /** Joins the confirmed bill with the bank's charge, then imports the same statement again. */
  const join = async (row: { occurredAt: string; amount?: number }) => {
    const preview = await run(row, true);
    const { joined } = await run({ ...row, bill: preview.rows[0]!.bills[0]!.key });
    assert.equal(joined, 1);
    assert.equal((await run(row)).skipped, 1, 'the same statement again is a duplicate');
    assert.equal(ledger.count('transaction'), 1);
  };
  const occurredAt = () =>
    new Date(Number(sqlite.prepare('SELECT occurred_at AS at FROM "transaction"').get()!.at)).toISOString();
  return { ...ledger, at, adjust, balanceOf, confirmBill, join, occurredAt };
}

test('a recurring transfer confirmed after an adjustment of the same day moves both balances', async (t) => {
  const s = setup(t);
  await s.adjust(PRODUCT, 7000, NINE);
  await s.adjust(OTHER, 500, NINE);
  const { id } = await createRecurringTransfer(s.db, USER_ID, {
    name: 'To savings',
    amountCents: 10_000,
    currency: 'COP',
    from: PRODUCT,
    to: OTHER,
    frequency: 'monthly',
    startsOn: TODAY,
  });
  // 10:00 in Bogotá: it counts at once, before noon too (#198).
  s.at(TEN);
  await confirmRecurringTransfer(s.db, USER_ID, { id });
  assert.equal(await s.balanceOf(PRODUCT.id), 6900);
  assert.equal(await s.balanceOf(OTHER.id), 600);
});

test('joining a bill with a charge of the same day leaves the balance and the time as they were', async (t) => {
  const s = setup(t);
  await s.adjust(PRODUCT, 1000, NINE);
  await s.confirmBill(TEN);
  assert.equal(await s.balanceOf(PRODUCT.id), 950);
  s.at(ELEVEN);
  await s.join({ occurredAt: TODAY });
  assert.equal(await s.balanceOf(PRODUCT.id), 950);
  assert.equal(s.occurredAt(), TEN);
});

test('a bill confirmed before the adjustment stays before it', async (t) => {
  const s = setup(t);
  await s.confirmBill(NINE);
  await s.adjust(PRODUCT, 1000, TEN);
  s.at(ELEVEN);
  await s.join({ occurredAt: TODAY });
  assert.equal(await s.balanceOf(PRODUCT.id), 1000);
  assert.equal(s.occurredAt(), NINE);
});

test('a charge of another day takes the bank day and, with no adjustment, the same balance', async (t) => {
  const s = setup(t);
  await s.confirmBill(TEN);
  await s.join({ occurredAt: '2026-11-09' });
  assert.equal(await s.balanceOf(PRODUCT.id), -50);
  assert.equal(s.occurredAt(), '2026-11-10T04:59:59.999Z');
});

test('an adjustment made on the bank day itself does not absorb a bill confirmed the day after', async (t) => {
  const s = setup(t);
  await s.adjust(PRODUCT, 1000, '2026-11-09T20:00:00.000Z');
  await s.confirmBill(TEN);
  await s.join({ occurredAt: '2026-11-09' });
  assert.equal(await s.balanceOf(PRODUCT.id), 950);
});

test('a charge the bank dates before a later adjustment was already in the balance seen', async (t) => {
  const s = setup(t);
  // The user sees 1,000 today and confirms the bill after. The bank then says it was paid yesterday,
  // so those 1,000 already lacked it: 1,000 is right and 950 would subtract it twice (D2).
  await s.adjust(PRODUCT, 1000, NINE);
  await s.confirmBill(TEN);
  assert.equal(await s.balanceOf(PRODUCT.id), 950);
  s.at(ELEVEN);
  await s.join({ occurredAt: '2026-11-09' });
  assert.equal(await s.balanceOf(PRODUCT.id), 1000);
});

test('a charge of another amount moves the balance by the difference', async (t) => {
  const s = setup(t);
  await s.adjust(PRODUCT, 1000, NINE);
  await s.confirmBill(TEN);
  s.at(ELEVEN);
  await s.join({ occurredAt: TODAY, amount: 52 });
  assert.equal(await s.balanceOf(PRODUCT.id), 948);
});

test('confirming with an earlier date books it on that date', async (t) => {
  const s = setup(t);
  const { id } = await createRecurringExpense(s.db, USER_ID, {
    name: 'Internet',
    amount: 50,
    source: PRODUCT,
    categoryId: 'category-1',
    frequency: 'monthly',
    startsOn: TODAY,
  });
  await confirmRecurringExpense(s.db, USER_ID, { id, occurredAt: '2026-11-08T17:00:00.000Z' });
  assert.equal(s.occurredAt(), '2026-11-08T17:00:00.000Z');
});
