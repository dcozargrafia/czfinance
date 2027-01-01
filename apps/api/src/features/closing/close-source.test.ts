import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  beforeNextBatch,
  CARD,
  codeOf,
  DEBIT,
  openLedger,
  OTHER,
  PRODUCT,
  USER_ID,
  WALLET,
} from './closing.fixture.ts';

const { closeSource } = await import('./close-source.ts');
const { getClosingState } = await import('./get-closing-state.ts');
const { getBalances, toBalancesView } = await import('../balances/get-balances.ts');
const { getBalanceHistory } = await import('../balances/get-balance-history.ts');
const { listCardCycles } = await import('../card-statements/list-card-cycles.ts');
const { cardPaymentScan } = await import('../due-reminders/due-card-payments.ts');

type Ledger = ReturnType<typeof openLedger>;
const TOMORROW = Date.now() + 86_400_000;

const recurring = (column: string, id: string, active = 1) => `
  INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, ${column}, category_id, frequency, starts_on, next_due_on, active, created_at)
  VALUES ('bill-${id}', '${USER_ID}', 'Gym', 100, 'COP', '${id}', 'category-1', 'monthly', '2026-01-01', '2026-02-01', ${active}, 1);`;
const transferRow = (to: string, id: string, received: string) => `
  INSERT INTO transfer (id, user_id, from_product_id, ${to}, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, received_at, created_at)
  VALUES ('transfer-${id}', '${USER_ID}', 'product-2', '${id}', 100, 'COP', 100, 'COP', 1000, ${received}, 1);`;
const link = `
  INSERT INTO bank_connection (id, user_id, aspsp_name, aspsp_country, status, created_at) VALUES ('conn-1', '${USER_ID}', 'Bank', 'CO', 'active', 1);
  INSERT INTO bank_account_link (id, user_id, connection_id, identification_hash, eb_account_uid, currency, product_id)
  VALUES ('link-1', '${USER_ID}', 'conn-1', 'hash', 'uid', 'COP', 'product-1');`;
const pocket = (closedAt = 'null') => `
  INSERT INTO product (id, user_id, bank_account_id, type, name, currency, parent_product_id, closed_at, created_at)
  VALUES ('pocket-1', '${USER_ID}', 'account-1', 'pocket', 'Trips', 'COP', 'product-1', ${closedAt}, 3);`;

/** Each thing that stops the account from closing, with what the user is told. */
const REASONS: [name: string, arrange: (ledger: Ledger) => void, blocker: Record<string, unknown>][] = [
  [
    'a balance of one cent',
    ({ movement }) => movement('product_id', 'product-1', 'income', 1),
    { reason: 'balance', amount: 0.01, currency: 'COP' },
  ],
  [
    'an overdraft left by its debit card',
    ({ movement }) => movement('card_id', 'debit-1', 'expense', 500),
    { reason: 'balance', amount: -5, currency: 'COP' },
  ],
  [
    'the debt of its credit card',
    ({ movement }) => movement('card_id', 'card-1', 'expense', 500),
    { reason: 'debt', card: { id: 'card-1', name: 'Visa' }, amount: 5, currency: 'COP' },
  ],
  [
    'a debt in another currency',
    ({ movement }) => movement('card_id', 'card-1', 'expense', 700, { currency: 'USD', primary: 2800 }),
    { reason: 'debt', card: { id: 'card-1', name: 'Visa' }, amount: 7, currency: 'USD' },
  ],
  [
    'a card with money in its favour',
    ({ movement }) => movement('card_id', 'card-1', 'income', 500),
    { reason: 'debt', card: { id: 'card-1', name: 'Visa' }, amount: -5, currency: 'COP' },
  ],
  [
    'a transfer on its way in',
    ({ sqlite }) => sqlite.exec(transferRow('to_product_id', 'product-1', 'null')),
    { reason: 'in_transit', count: 1 },
  ],
  [
    'a card payment on its way',
    ({ sqlite }) => sqlite.exec(transferRow('to_card_id', 'card-1', 'null')),
    { reason: 'in_transit', count: 1 },
  ],
  [
    'a movement dated later',
    ({ movement }) => movement('product_id', 'product-1', 'expense', 100, { at: TOMORROW }),
    { reason: 'future', count: 1 },
  ],
  [
    'an active recurring expense',
    ({ sqlite }) => sqlite.exec(recurring('product_id', 'product-1')),
    { reason: 'recurring', names: ['Gym'] },
  ],
  [
    'an active recurring expense on one of its cards',
    ({ sqlite }) => sqlite.exec(recurring('card_id', 'debit-1')),
    { reason: 'recurring', names: ['Gym'] },
  ],
  [
    'an active recurring transfer into it',
    ({ sqlite }) =>
      sqlite.exec(`INSERT INTO recurring_transfer (id, user_id, name, amount_cents, currency, from_product_id, to_product_id, frequency, starts_on, next_due_on, active, created_at)
        VALUES ('plan-1', '${USER_ID}', 'Save', 100, 'COP', 'product-2', 'product-1', 'monthly', '2026-01-01', '2026-02-01', 1, 1)`),
    { reason: 'recurring', names: ['Save'] },
  ],
  [
    'an open pocket',
    ({ sqlite }) => sqlite.exec(pocket()),
    { reason: 'pockets', pockets: [{ id: 'pocket-1', name: 'Trips' }] },
  ],
  ['a linked bank', ({ sqlite }) => sqlite.exec(link), { reason: 'bank_link' }],
];

for (const [name, arrange, blocker] of REASONS) {
  test(`an account does not close with ${name}`, async () => {
    const ledger = openLedger();
    arrange(ledger);

    assert.deepEqual((await getClosingState(ledger.db, USER_ID, PRODUCT)).blockers, [blocker]);
    await assert.rejects(closeSource(ledger.db, USER_ID, PRODUCT), {
      code: 'source_not_closable',
      status: 409,
      issues: [blocker],
    });
    assert.equal(ledger.closedAt('product', 'product-1'), null);
    assert.equal(ledger.closedAt('card', 'card-1'), null);
  });
}

test('every reason comes back at once', async () => {
  const { db, sqlite, movement } = openLedger();
  movement('product_id', 'product-1', 'income', 100);
  movement('card_id', 'card-1', 'expense', 100);
  movement('product_id', 'product-1', 'income', 100, { at: TOMORROW });
  sqlite.exec(
    transferRow('to_product_id', 'product-1', 'null') + recurring('product_id', 'product-1') + pocket() + link,
  );

  const { blockers } = await getClosingState(db, USER_ID, PRODUCT);
  assert.deepEqual(
    blockers.map(({ reason }) => reason),
    ['balance', 'debt', 'in_transit', 'future', 'recurring', 'pockets', 'bank_link'],
  );
});

test('a stopped recurring item, a closed pocket and a recorded statement with no debt do not stop it', async () => {
  const { db, sqlite, closedAt } = openLedger();
  sqlite.exec(recurring('product_id', 'product-1', 0) + pocket('5'));
  sqlite.exec(`INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at)
    VALUES ('statement-1', '${USER_ID}', 'card-1', '2026-09-30', '2026-10-20', 5000, 1)`);

  await closeSource(db, USER_ID, PRODUCT);
  assert.ok(closedAt('product', 'product-1'));
});

test('closing an account closes its open cards at the same instant, and nothing else', async () => {
  const { db, sqlite, closedAt } = openLedger();
  sqlite.exec(`UPDATE card SET closed_at = 5 WHERE id = 'debit-1'`);
  assert.deepEqual((await getClosingState(db, USER_ID, PRODUCT)).closesCards, [{ id: 'card-1', name: 'Visa' }]);

  await closeSource(db, USER_ID, PRODUCT);

  assert.equal(closedAt('card', 'card-1'), closedAt('product', 'product-1'));
  assert.equal(closedAt('card', 'debit-1'), 5);
  assert.equal(closedAt('product', 'product-2'), null);
});

test('a card and a cash wallet close on their own; a debit card ignores the balance of its account', async () => {
  const { db, closedAt, movement } = openLedger();
  movement('card_id', 'debit-1', 'expense', 500);
  await closeSource(db, USER_ID, CARD);
  await closeSource(db, USER_ID, DEBIT);
  await closeSource(db, USER_ID, WALLET);

  assert.ok(closedAt('card', 'card-1') && closedAt('card', 'debit-1') && closedAt('cash_wallet', 'wallet-1'));
  assert.equal(closedAt('product', 'product-1'), null);
});

test('closing changes no balance and no month of the history', async () => {
  const { db, movement } = openLedger();
  movement('product_id', 'product-1', 'income', 90_000, { at: Date.now() - 100 * 86_400_000 });
  movement('product_id', 'product-1', 'expense', 90_000, { at: Date.now() - 10 * 86_400_000 });
  movement('product_id', 'product-2', 'income', 700);
  // The last point of a history is now, so its instant differs between two reads.
  const totals = async (filters: Parameters<typeof getBalanceHistory>[2]) =>
    (await getBalanceHistory(db, USER_ID, filters)).map(({ at: _at, ...point }) => point);
  const read = async () => ({
    balances: toBalancesView(await getBalances(db, USER_ID)),
    history: await totals({ months: 6 }),
    own: await totals({ months: 6, sourceType: 'product', sourceId: 'product-1' }),
  });
  const before = await read();
  await closeSource(db, USER_ID, PRODUCT);
  assert.deepEqual(await read(), before);
});

test('a movement that lands between the check and the write keeps the account open', async () => {
  const { db, d1, movement, closedAt } = openLedger();
  // The first batch reads the state; the one after it writes the close.
  beforeNextBatch(d1, () => beforeNextBatch(d1, () => void movement('product_id', 'product-1', 'income', 100)));

  assert.equal(await codeOf(closeSource(db, USER_ID, PRODUCT)), 'source_changed');
  assert.equal(closedAt('product', 'product-1'), null);
  assert.equal(closedAt('card', 'card-1'), null);
});

test('a closed card waits for no payment: no cycle, no reminder', async () => {
  const { db, sqlite } = openLedger();
  sqlite.exec(`UPDATE card SET statement_day = 10, due_day = 20 WHERE id = 'card-1'`);
  const cycles = () => listCardCycles(db, USER_ID, '2026-10-15', 'America/Bogota');
  assert.equal((await cycles()).length, 1);
  assert.equal((await cardPaymentScan(db, USER_ID, '2026-10-15')).length, 1);

  await closeSource(db, USER_ID, CARD);
  assert.equal((await cycles()).length, 0);
  assert.equal((await cardPaymentScan(db, USER_ID, '2026-10-15')).length, 0);
});

test("another user's account is not found, and stays as it was", async () => {
  const { db, sqlite, closedAt } = openLedger();
  sqlite.exec(
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Eve', 'eve@example.com', 1, 1, 1)`,
  );
  assert.equal(await codeOf(getClosingState(db, 'user-2', OTHER)), 'source_not_found');
  assert.equal(await codeOf(closeSource(db, 'user-2', OTHER)), 'source_not_found');
  assert.equal(closedAt('product', 'product-2'), null);
});
