import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';
import { assetsAndLiabilities, computeBalancesAt, computeBalanceSeries, monthEnds } from './compute-balances.ts';

const { createDb } = await import('../../db.ts');
const { getBalances, getLedger } = await import('./get-balances.ts');
const { getBalanceHistory } = await import('./get-balance-history.ts');
const { balanceTools } = await import('./balances.tools.ts');
const { adjustBalance } = await import('../balance-adjustments/adjust-balance.ts');

test('cumulative history matches per-date replay, including in-transit order and foreign adjustments', async () => {
  const now = new Date('2026-03-20T12:00:00Z');
  mock.timers.enable({ apis: ['Date'], now });
  try {
    const { sqlite, d1 } = openTestDb();
    seedCardUser(sqlite);
    sqlite.exec(`
      insert into cash_wallet (id, user_id, name, currency, created_at)
      values ('usd-wallet', 'user-1', 'USD wallet', 'USD', 0);
      insert into "transaction" (id, user_id, type, amount_cents, currency, primary_amount_cents, card_id, category_id, occurred_at)
      values ('later-charge', 'user-1', 'expense', 10, 'USD', 6000, 'card-1', 'category-1', unixepoch('2026-01-20') * 1000),
             ('imported-charge', 'user-1', 'expense', 100, 'USD', 40000, 'card-1', 'category-1', unixepoch('2026-01-05') * 1000);
      insert into balance_adjustment (id, user_id, card_id, currency, observed_balance_cents, delta_cents, adjusted_at)
      values ('observation', 'user-1', 'card-1', 'USD', 70, -1, unixepoch('2026-01-20') * 1000);
      insert into transfer (id, user_id, from_product_id, from_cash_wallet_id, to_product_id, to_card_id, sent_amount_cents,
        sent_currency, received_amount_cents, received_currency, cost_basis_cents, sent_at, received_at)
      values ('payment', 'user-1', 'product-1', null, null, 'card-1', 8000, 'COP', 20, 'USD', 8000,
              unixepoch('2026-01-10') * 1000, unixepoch('2026-02-05') * 1000),
             ('pending-usd', 'user-1', null, 'usd-wallet', 'product-1', null, 5, 'USD', 2000, 'COP', null,
              unixepoch('2026-01-11') * 1000, null),
             ('pending-cop', 'user-1', 'product-1', null, null, 'card-1', 900, 'COP', 2, 'USD', null,
              unixepoch('2026-01-12') * 1000, null),
             ('edited-date', 'user-1', 'product-1', null, null, 'card-1', 4000, 'COP', 10, 'USD', 4000,
              unixepoch('2026-03-01') * 1000, unixepoch('2026-01-15') * 1000);
    `);
    const db = createDb(d1);
    const ledger = await getLedger(db, USER_ID);
    const dates = monthEnds(24, now);
    const expected = dates.map((at) => computeBalancesAt({ ...ledger, at }));
    assert.deepEqual(computeBalanceSeries(ledger, dates), expected);
    const [january, february, march] = expected.slice(-3);
    assert.deepEqual(january!.inTransit, [
      { currency: 'COP', amountCents: 8900 },
      { currency: 'USD', amountCents: 5 },
    ]);
    assert.deepEqual(february!.inTransit, [
      { currency: 'USD', amountCents: 5 },
      { currency: 'COP', amountCents: 900 },
    ]);
    assert.deepEqual(
      [january, february, march].map((b) => b!.creditCards[0]!.totalCents),
      [29273, 21273, 21400],
    );
    assert.deepEqual(
      await getBalanceHistory(db, USER_ID, { months: 24, sourceType: 'card', sourceId: 'card-1' }),
      expected.map((balances, i) => ({
        at: dates[i],
        totals: assetsAndLiabilities(balances),
        source: { currency: 'COP', amountCents: balances.creditCards[0]!.totalCents },
      })),
    );
  } finally {
    mock.timers.reset();
  }
});

test('balances and card debt still count an excluded movement', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, excluded, occurred_at, created_at) VALUES
      ('income', 'user-1', 'income', 100000, 'COP', 'product-1', 'category-1', 1, 1000, 1),
      ('expense', 'user-1', 'expense', 20000, 'COP', 'product-1', 'category-1', 1, 2000, 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, card_id, category_id, excluded, occurred_at, created_at) VALUES
      ('charge', 'user-1', 'expense', 30000, 'COP', 'card-1', 'category-1', 1, 3000, 1);
  `);

  const balances = await getBalances(createDb(d1), USER_ID);

  assert.equal(
    balances.accounts.find((account) => account.ref.type === 'product' && account.ref.id === 'product-1')?.balanceCents,
    80000,
  );
  assert.equal(balances.creditCards[0]?.totalCents, 30000);
});

test('list_accounts keeps the account-tree debit-card order without reloading the tree', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`
    insert into bank (id, user_id, name, created_at) values ('bank-0', 'user-1', 'Earlier bank', 0);
    insert into bank_account (id, user_id, bank_id, name, created_at)
    values ('account-0', 'user-1', 'bank-0', 'Earlier account', 2);
    insert into product (id, user_id, bank_account_id, type, name, currency, parent_product_id, created_at)
    values ('product-0', 'user-1', 'account-0', 'checking', 'Earlier bank product', 'USD', null, 2),
           ('pocket-1', 'user-1', 'account-1', 'pocket', 'Pocket', 'COP', 'product-1', 0);
    insert into card (id, user_id, product_id, kind, name, created_at)
    values ('debit-z', 'user-1', 'product-1', 'debit', 'First at tie', 1),
           ('debit-a', 'user-1', 'product-1', 'debit', 'Second at tie', 1),
           ('debit-0', 'user-1', 'product-0', 'debit', 'First bank', 2),
           ('debit-pocket', 'user-1', 'pocket-1', 'debit', 'Excluded', 0);
  `);
  const read = mock.method(d1, 'prepare');
  const { execute } = balanceTools[0];
  assert.ok(execute);
  const ctx = { context: { db: createDb(d1), userId: USER_ID } } as Parameters<typeof execute>[1];
  const result = (await execute({}, ctx)) as { debitCards: unknown[] };
  assert.deepEqual(result.debitCards, [
    {
      source: { type: 'card', id: 'debit-0' },
      name: 'First bank',
      currency: 'USD',
      spendsFrom: 'Earlier bank product',
    },
    { source: { type: 'card', id: 'debit-z' }, name: 'First at tie', currency: 'COP', spendsFrom: 'Card' },
    { source: { type: 'card', id: 'debit-a' }, name: 'Second at tie', currency: 'COP', spendsFrom: 'Card' },
  ]);
  assert.equal(read.mock.callCount(), 6);
});

test('an account opened today works its past back from the opening balance (#170)', async () => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-15T12:00:00Z') });
  try {
    const { sqlite, d1 } = openTestDb();
    seedCardUser(sqlite);
    const db = createDb(d1);
    const source = { type: 'product', id: 'product-1' } as const;
    await adjustBalance(db, USER_ID, { source, observedBalance: 1000, expectedBalance: 0 });
    // Two older months imported after the opening: the 1,000 observed already includes them.
    sqlite.exec(`
      insert into "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at)
      values ('october', 'user-1', 'expense', 20000, 'COP', 'product-1', 'category-1', unixepoch('2026-10-10') * 1000),
             ('november', 'user-1', 'expense', 11700, 'COP', 'product-1', 'category-1', unixepoch('2026-11-10') * 1000);
    `);

    const history = await getBalanceHistory(db, USER_ID, { months: 4, sourceType: 'product', sourceId: 'product-1' });

    assert.deepEqual(
      history.map((point) => point.source!.amountCents),
      [1317_00, 1117_00, 1000_00, 1000_00],
    );
  } finally {
    mock.timers.reset();
  }
});
