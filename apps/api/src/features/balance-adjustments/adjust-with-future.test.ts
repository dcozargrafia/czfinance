import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { adjustBalance, adjustBalanceInput } = await import('./adjust-balance.ts');
const { getBalances } = await import('../balances/get-balances.ts');
const { balanceTools } = await import('../balances/balances.tools.ts');
const { currentBalanceOf } = await import('../balances/compute-balances.ts');

const NOW = Date.parse('2026-10-15T15:00:00Z');
const YESTERDAY = Date.parse('2026-10-14T15:00:00Z');
const IN_FIVE_DAYS = Date.parse('2026-10-20T15:00:00Z');

beforeEach(() => mock.timers.enable({ apis: ['Date'], now: NOW }));
afterEach(() => mock.timers.reset());

const product = { type: 'product', id: 'product-1' } as const;
const card = { type: 'card', id: 'card-1' } as const;
const wallet = { type: 'cash_wallet', id: 'wallet-1' } as const;
type Source = typeof product | typeof card | typeof wallet;
const columns = { product: 'product_id', card: 'card_id', cash_wallet: 'cash_wallet_id' };

function openLedger() {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(
    `INSERT INTO cash_wallet (id, user_id, name, currency, created_at) VALUES ('wallet-1', 'user-1', 'Cash', 'COP', 1);
     INSERT INTO user_currency (user_id, code, created_at) VALUES ('user-1', 'COP', 1), ('user-1', 'USD', 1);`,
  );
  return { sqlite, db: createDb(d1) };
}

const addMovement = (
  sqlite: DatabaseSync,
  source: Source,
  type: 'income' | 'expense',
  cents: number,
  at: number,
  currency = 'COP',
) =>
  sqlite
    .prepare(
      `INSERT INTO \`transaction\` (id, user_id, type, amount_cents, currency, primary_amount_cents, ${columns[source.type]}, category_id, occurred_at, created_at)
       VALUES (?, 'user-1', ?, ?, ?, ?, ?, 'category-1', ?, 1)`,
    )
    .run(crypto.randomUUID(), type, cents, currency, currency === 'COP' ? null : cents * 4000, source.id, at);

const adjustmentCount = (sqlite: DatabaseSync) =>
  sqlite.prepare('SELECT count(*) AS count FROM balance_adjustment').get()!.count;

type Db = ReturnType<typeof createDb>;
/** The balance the screen shows at `at`, in cents. */
const screenAt = async (db: Db, source: Source, at: number, currency = 'COP') =>
  currentBalanceOf(await getBalances(db, USER_ID, undefined, new Date(at)), source, currency);

// `today` is the balance on screen; `later` is what the movement in five days adds to it.
const cases = [
  { name: 'a product', source: product, currency: 'COP', kinds: ['income', 'expense'], later: -300 },
  { name: 'a cash wallet', source: wallet, currency: 'COP', kinds: ['income', 'expense'], later: -300 },
  { name: 'a credit card debt', source: card, currency: 'COP', kinds: ['expense', 'expense'], later: 300 },
  { name: 'a foreign card debt', source: card, currency: 'USD', kinds: ['expense', 'expense'], later: 300 },
] as const;

for (const { name, source, currency, kinds, later } of cases) {
  test(`${name} with a future movement takes the balance given, and the movement counts on its date`, async () => {
    const { sqlite, db } = openLedger();
    addMovement(sqlite, source, kinds[0], 1_000_00, YESTERDAY, currency);
    addMovement(sqlite, source, kinds[1], 300_00, IN_FIVE_DAYS, currency);

    const result = await adjustBalance(db, USER_ID, { source, currency, observedBalance: 900, expectedBalance: 1000 });

    assert.deepEqual(result, { delta: -100, balance: 900 });
    assert.equal(await screenAt(db, source, NOW, currency), 900_00);
    assert.equal(await screenAt(db, source, IN_FIVE_DAYS, currency), (900 + later) * 100);
  });
}

test('adjusting to the amount that includes the future movement is written', async () => {
  const { sqlite, db } = openLedger();
  addMovement(sqlite, product, 'income', 1_000_00, YESTERDAY);
  addMovement(sqlite, product, 'expense', 300_00, IN_FIVE_DAYS);

  const result = await adjustBalance(db, USER_ID, { source: product, observedBalance: 700 });

  assert.deepEqual(result, { delta: -300, balance: 700 });
  assert.equal(adjustmentCount(sqlite), 1);
});

test('a balance that already matches the screen writes nothing and returns it', async () => {
  const { sqlite, db } = openLedger();
  addMovement(sqlite, product, 'income', 1_000_00, YESTERDAY);
  addMovement(sqlite, product, 'expense', 300_00, IN_FIVE_DAYS);

  const result = await adjustBalance(db, USER_ID, { source: product, observedBalance: 1000, expectedBalance: 1000 });

  assert.deepEqual(result, { delta: 0, balance: 1000 });
  assert.equal(adjustmentCount(sqlite), 0);
});

test('a transfer that arrives in the future counts at its destination only on that date', async () => {
  const { sqlite, db } = openLedger();
  addMovement(sqlite, product, 'income', 1_000_00, YESTERDAY);
  sqlite.exec(
    `INSERT INTO transfer (id, user_id, from_product_id, to_cash_wallet_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, received_at, created_at)
     VALUES ('transfer-1', 'user-1', 'product-1', 'wallet-1', 20000, 'COP', 20000, 'COP', ${YESTERDAY}, ${IN_FIVE_DAYS}, 1)`,
  );

  const result = await adjustBalance(db, USER_ID, { source: wallet, observedBalance: 50, expectedBalance: 0 });

  assert.deepEqual(result, { delta: 50, balance: 50 });
  assert.equal(await screenAt(db, wallet, NOW), 50_00);
  assert.equal(await screenAt(db, wallet, IN_FIVE_DAYS), 250_00);
});

test('a backdated adjustment returns the balance of today, without the future movement', async () => {
  const { sqlite, db } = openLedger();
  addMovement(sqlite, product, 'income', 50_00, YESTERDAY);
  addMovement(sqlite, product, 'expense', 300_00, IN_FIVE_DAYS);

  const result = await adjustBalance(db, USER_ID, {
    source: product,
    observedBalance: 150,
    adjustedAt: '2026-10-05T12:00:00Z',
  });

  assert.deepEqual(result, { delta: 150, balance: 200 });
});

test('the account list an assistant reads shows the balance of the screen', async () => {
  const { sqlite, db } = openLedger();
  addMovement(sqlite, product, 'income', 1_000_00, YESTERDAY);
  addMovement(sqlite, product, 'expense', 300_00, IN_FIVE_DAYS);
  addMovement(sqlite, card, 'expense', 300_00, IN_FIVE_DAYS);

  const { execute } = balanceTools[0];
  assert.ok(execute);
  const ctx = { context: { db, userId: USER_ID } } as Parameters<typeof execute>[1];
  const result = (await execute({}, ctx)) as {
    accounts: { source: { id: string }; balance: number }[];
    creditCards: { total: number }[];
  };

  assert.equal(result.accounts.find((account) => account.source.id === product.id)?.balance, 1000);
  assert.equal(result.creditCards[0]?.total, 0);
});

test('an adjustment dated in the future is not valid input; one dated now or before is', () => {
  const accepts = (adjustedAt: number) =>
    adjustBalanceInput.safeParse({
      source: product,
      observedBalance: 900,
      adjustedAt: new Date(adjustedAt).toISOString(),
    }).success;

  assert.equal(accepts(IN_FIVE_DAYS), false);
  assert.equal(accepts(NOW + 1), false);
  assert.equal(accepts(NOW), true);
  assert.equal(accepts(YESTERDAY), true);
});
