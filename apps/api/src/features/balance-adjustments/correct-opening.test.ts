import assert from 'node:assert/strict';
import { mock, test, type TestContext } from 'node:test';
import { beforeNextBatch, codeOf, openLedger } from '../closing/closing.fixture.ts';
import { USER_ID } from '../../test/seed.ts';

const { adjustBalance } = await import('./adjust-balance.ts');
const { correctOpening, previewOpening } = await import('./correct-opening.ts');
const { listSourceAdjustments } = await import('./list-balance-adjustments.ts');
const { getBalanceHistory } = await import('../balances/get-balance-history.ts');
const { getBalances } = await import('../balances/get-balances.ts');
const { closeSource } = await import('../closing/close-source.ts');

const source = { type: 'product', id: 'product-1' } as const;
const card = { type: 'card', id: 'card-1' } as const;

/** Mid December, with the clock in the test's hands. */
function open(t: TestContext) {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-15T15:00:00Z') });
  t.after(() => mock.timers.reset());
  const ledger = openLedger();
  const { db, sqlite } = ledger;
  const adjust = async (observedBalance: number, extra: { adjustedAt?: string } = {}) => {
    await adjustBalance(db, USER_ID, { source, observedBalance, ...extra });
    mock.timers.tick(60_000);
  };
  const listed = (ref: { type: 'product' | 'card'; id: string } = source) =>
    listSourceAdjustments(db, USER_ID, { sourceType: ref.type, sourceId: ref.id });
  const openingId = async (ref?: Parameters<typeof listed>[0]) => (await listed(ref)).find((row) => row.isOpening)!.id;
  /** September to December, December being now. */
  const months = async () =>
    (await getBalanceHistory(db, USER_ID, { months: 4, sourceType: 'product', sourceId: source.id })).map(
      (point) => point.source!.amountCents / 100,
    );
  const today = async () =>
    (await getBalances(db, USER_ID)).accounts.find((account) => account.ref.id === source.id)!.balanceCents / 100;
  const stored = () =>
    sqlite
      .prepare(
        'SELECT observed_balance_cents AS observed, delta_cents AS delta FROM balance_adjustment ORDER BY created_at',
      )
      .all()
      .map((row) => ({ ...row }));
  /** Corrects with what the preview announced, as the screen does. */
  const correct = async (id: string, observedBalance: number) => {
    const { corrected } = await previewOpening(db, USER_ID, id, observedBalance);
    return correctOpening(db, USER_ID, id, { observedBalance, announced: corrected });
  };
  return { ...ledger, adjust, listed, openingId, months, today, stored, correct };
}

/** The issue: 100,000 typed instead of 1,000, then two months imported. */
async function mistyped(t: TestContext) {
  const ledger = open(t);
  await ledger.adjust(100_000);
  ledger.movement('product_id', 'product-1', 'expense', 150_00, { at: Date.parse('2026-10-10T17:00:00Z') });
  ledger.movement('product_id', 'product-1', 'expense', 200_00, { at: Date.parse('2026-11-10T17:00:00Z') });
  return ledger;
}

test('with a later adjustment, the past follows the correction and today stays', async (t) => {
  const { adjust, correct, listed, months, openingId, today } = await mistyped(t);
  await adjust(1000);
  assert.deepEqual(await months(), [100_350, 100_200, 100_000, 1000]);

  const announced = await correct(await openingId(), 1000);

  assert.deepEqual(announced, { balance: 1000, cardTotal: null });
  assert.equal(await today(), 1000);
  assert.deepEqual(await months(), [1350, 1200, 1000, 1000]);
  assert.deepEqual(
    (await listed()).map(({ observedBalance, delta, isOpening }) => ({ observedBalance, delta, isOpening })),
    [
      { observedBalance: 1000, delta: 0, isOpening: false },
      { observedBalance: 1000, delta: 1350, isOpening: true },
    ],
  );
});

test('without a later adjustment, today moves by what was corrected', async (t) => {
  const { correct, db, months, openingId, today } = await mistyped(t);
  const id = await openingId();

  const { current, corrected } = await previewOpening(db, USER_ID, id, 1000);
  assert.deepEqual([current.balance, corrected.balance], [100_000, 1000]);

  assert.deepEqual(await correct(id, 1000), corrected);
  assert.equal(await today(), corrected.balance);
  assert.deepEqual(await months(), [1350, 1200, 1000, 1000]);
});

test('the preview writes nothing, and saving the same amount neither writes nor fails', async (t) => {
  const { db, openingId, stored } = await mistyped(t);
  const id = await openingId();
  const before = stored();

  await previewOpening(db, USER_ID, id, 1000);
  await correctOpening(db, USER_ID, id, {
    observedBalance: 100_000,
    announced: { balance: 5, cardTotal: null },
  });

  assert.deepEqual(stored(), before);
});

test('with an older balance recorded later, that one is the opening for the list, the correction and the history', async (t) => {
  const { adjust, correct, listed, months, today, db, movement } = open(t);
  // A movement before the older balance, so it is not marked as an opening when it is written.
  await adjust(1000);
  movement('product_id', 'product-1', 'expense', 50_00, { at: Date.parse('2026-09-10T17:00:00Z') });
  await adjust(700, { adjustedAt: '2026-10-31T12:00:00Z' });
  assert.deepEqual(await months(), [700, 700, 700, 1000]);

  const [marked, older] = await listed();
  assert.deepEqual([marked!.isOpening, older!.isOpening], [false, true]);
  assert.equal(await codeOf(previewOpening(db, USER_ID, marked!.id, 1)), 'adjustment_not_opening');

  await correct(older!.id, 600);
  assert.deepEqual(await months(), [600, 600, 600, 1000]);
  assert.equal(await today(), 1000);
});

test('a card has one opening per currency, and its total is announced when the average cost changes', async (t) => {
  const { correct, db, listed, movement, sqlite } = open(t);
  sqlite.exec(`INSERT INTO user_currency (user_id, code, created_at) VALUES ('${USER_ID}', 'USD', 1)`);
  const observe = async (observedBalance: number, currency: string) => {
    await adjustBalance(db, USER_ID, { source: card, observedBalance, currency });
    mock.timers.tick(60_000);
  };
  await observe(5000, 'COP');
  await observe(100, 'USD');
  movement('card_id', 'card-1', 'expense', 50_00, { at: Date.now(), currency: 'USD', primary: 200_000_00 });
  mock.timers.tick(60_000);
  await observe(120, 'USD');
  const openings = (await listed(card)).filter((row) => row.isOpening);
  assert.deepEqual(openings.map((row) => row.currency).toSorted(), ['COP', 'USD']);
  const usd = openings.find((row) => row.currency === 'USD')!;

  const { current, corrected, cardCurrency } = await previewOpening(db, USER_ID, usd.id, 10);
  assert.equal(cardCurrency, 'COP');
  assert.deepEqual(current, { balance: 120, cardTotal: 165_000 });
  assert.deepEqual(corrected, { balance: 120, cardTotal: 405_000 });

  // A stale total is refused, even though the debt itself is the announced one.
  assert.equal(
    await codeOf(correctOpening(db, USER_ID, usd.id, { observedBalance: 10, announced: current })),
    'balance_changed',
  );
  await correct(usd.id, 10);
  const debt = (await getBalances(db, USER_ID)).creditCards.find((item) => item.ref.id === card.id)!;
  assert.equal(debt.totalCents, 405_000_00);
});

test('an opening can become a credit in favour, or zero, and stays an opening', async (t) => {
  const { correct, openingId, today } = await mistyped(t);
  const id = await openingId();
  await correct(id, 0);
  assert.equal(await today(), 0);
  await correct(id, -40.25);
  assert.equal(await today(), -40.25);
  assert.equal(await openingId(), id);
});

test('nothing is written when today is no longer the announced balance', async (t) => {
  const { db, movement, openingId, stored } = await mistyped(t);
  const id = await openingId();
  const before = stored();
  const { corrected } = await previewOpening(db, USER_ID, id, 1000);
  movement('product_id', 'product-1', 'expense', 10_00, { at: Date.now() });

  assert.equal(
    await codeOf(correctOpening(db, USER_ID, id, { observedBalance: 1000, announced: corrected })),
    'balance_changed',
  );
  assert.deepEqual(stored(), before);
});

test('an adjustment that lands between the read and the write refuses the correction', async (t) => {
  const { correct, d1, openingId, sqlite, stored } = await mistyped(t);
  const id = await openingId();
  beforeNextBatch(d1, () =>
    sqlite.exec(`INSERT INTO balance_adjustment
      (id, user_id, product_id, currency, observed_balance_cents, delta_cents, is_opening, adjusted_at, created_at)
      VALUES ('meanwhile', '${USER_ID}', 'product-1', 'COP', 90000, 0, 0, ${Date.now()}, 1)`),
  );

  assert.equal(await codeOf(correct(id, 1000)), 'balance_changed');
  assert.ok(stored().some((row) => row.observed === 100_000_00));
});

test('of two corrections at once, the second writes nothing', async (t) => {
  const { correct, d1, openingId, sqlite, stored } = await mistyped(t);
  const id = await openingId();
  beforeNextBatch(d1, () => sqlite.exec(`UPDATE balance_adjustment SET observed_balance_cents = 200000`));

  assert.equal(await codeOf(correct(id, 1000)), 'balance_changed');
  assert.deepEqual(
    stored().map((row) => row.observed),
    [2000_00],
  );
});

test('a closed source takes no correction, not even one closed between the read and the write', async (t) => {
  const { adjust, correct, d1, db, openingId, sqlite, stored } = await mistyped(t);
  await adjust(0);
  const id = await openingId();
  const before = stored();
  beforeNextBatch(d1, () => sqlite.exec(`UPDATE product SET closed_at = 5 WHERE id = 'product-1'`));
  assert.equal(await codeOf(correct(id, 1000)), 'source_closed');

  sqlite.exec('UPDATE product SET closed_at = null');
  await closeSource(db, USER_ID, source);
  assert.equal(await codeOf(previewOpening(db, USER_ID, id, 1000)), 'source_closed');
  assert.equal(
    await codeOf(
      correctOpening(db, USER_ID, id, { observedBalance: 1000, announced: { balance: 0, cardTotal: null } }),
    ),
    'source_closed',
  );
  assert.deepEqual(stored(), before);
});

test("another user can neither see nor correct someone's opening", async (t) => {
  const { db, openingId, stored } = await mistyped(t);
  const id = await openingId();
  const before = stored();
  const announced = { balance: 1000, cardTotal: null };

  assert.deepEqual(await listSourceAdjustments(db, 'user-2', { sourceType: 'product', sourceId: source.id }), []);
  assert.equal(await codeOf(previewOpening(db, 'user-2', id, 1000)), 'adjustment_not_found');
  assert.equal(
    await codeOf(correctOpening(db, 'user-2', id, { observedBalance: 1000, announced })),
    'adjustment_not_found',
  );
  assert.deepEqual(stored(), before);
});
