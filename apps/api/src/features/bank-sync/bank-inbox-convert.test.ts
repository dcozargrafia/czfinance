import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import {
  seedConsent,
  seedMovement,
  seedProduct,
  seedSettings,
  seedSyncRow,
  transactionRows,
} from '../../test/bank-sync-provider.ts';

// S1a: one waiting row whose other leg is not in the inbox becomes ONE transfer, with the other side
// picked by hand. S1b: the user pairs two rows the suggestion missed. S8: never income or expense.

type Scenario = Awaited<ReturnType<typeof twoBanks>>;

/** Ana with two banks mapped, an unmapped account, one in another currency, cash, and a credit card. */
async function twoBanks() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-openbank', 'EUR');
  seedProduct(app.sqlite, ana.userId, 'product-caixabank', 'EUR');
  seedProduct(app.sqlite, ana.userId, 'product-usd', 'USD');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-openbank', aspspName: 'Openbank' }, [
    { hash: 'hash-openbank', uid: 'link-openbank', productId: 'product-openbank' },
  ]);
  seedConsent(app.sqlite, ana.userId, { id: 'connection-caixabank', aspspName: 'CaixaBank' }, [
    { hash: 'hash-caixabank', uid: 'link-caixabank', productId: 'product-caixabank' },
    { hash: 'hash-unmapped', uid: 'link-unmapped', productId: null },
    { hash: 'hash-usd', uid: 'link-usd', currency: 'USD', productId: 'product-usd' },
  ]);
  // The other sides the picker offers: a cash wallet, and the credit card an expense may have paid.
  const cash = `insert into cash_wallet (id, user_id, name, currency, created_at) values ('wallet-cash', ?, 'Cash', 'EUR', 1)`;
  app.sqlite.prepare(cash).run(ana.userId);
  const credit = `insert into card (id, user_id, product_id, kind, name, created_at) values ('card-credit', ?, 'product-caixabank', 'credit', 'Visa', 1)`;
  app.sqlite.prepare(credit).run(ana.userId);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

/** The transfers this scenario wrote, with every side the conversion could have set. */
const transfers = (sqlite: DatabaseSync) =>
  (
    sqlite
      .prepare(
        'select id, from_product_id, from_cash_wallet_id, to_product_id, to_cash_wallet_id, to_card_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, note from transfer order by id',
      )
      .all() as Record<string, unknown>[]
  ).map((row) => ({ ...row }));

/** How each waiting row ended: accepted, and the transfer or the other half it points at. */
const rows = (sqlite: DatabaseSync) =>
  (
    sqlite
      .prepare('select external_id, status, transfer_id, pair_row_id from bank_sync_row order by external_id')
      .all() as Record<string, unknown>[]
  ).map((row) => ({ ...row }));

const post = (scenario: Scenario, path: string, body: unknown, cookie = scenario.cookie) =>
  scenario.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });

const acceptTransfer = (scenario: Scenario, body: unknown, cookie?: string) =>
  post(scenario, '/api/bank-sync/inbox/accept-transfer', body, cookie);

const acceptPair = (scenario: Scenario, body: unknown, cookie?: string) =>
  post(scenario, '/api/bank-sync/inbox/accept-pair', body, cookie);

test('a waiting expense becomes one transfer to the account the money arrived at (S1a, S8)', async () => {
  const scenario = await twoBanks();
  const rowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
    amountCents: 20000,
  });

  const res = await acceptTransfer(scenario, { rowId, otherSide: { type: 'product', id: 'product-caixabank' } });
  assert.equal(res.status, 200);
  const { transferId } = (await res.json()) as { transferId: string };

  assert.deepEqual(transfers(scenario.sqlite), [
    {
      id: transferId,
      from_product_id: 'product-openbank',
      from_cash_wallet_id: null,
      to_product_id: 'product-caixabank',
      to_cash_wallet_id: null,
      to_card_id: null,
      sent_amount_cents: 20000,
      sent_currency: 'EUR',
      received_amount_cents: 20000,
      received_currency: 'EUR',
      sent_at: Date.parse('2026-11-20T00:00:00Z'),
      note: null,
    },
  ]);
  // Nothing was earned or spent: no movement is left behind, only the transfer (D3, S8).
  assert.deepEqual(transactionRows(scenario.sqlite), []);
  assert.deepEqual(rows(scenario.sqlite), [
    { external_id: 'ref-out', status: 'accepted', transfer_id: transferId, pair_row_id: null },
  ]);

  const again = await acceptTransfer(scenario, { rowId, otherSide: { type: 'product', id: 'product-caixabank' } });
  assert.equal(again.status, 404);
  assert.equal(((await again.json()) as { code: string }).code, 'bank_sync_row_not_found');
  assert.equal(transfers(scenario.sqlite).length, 1, 'a second accept books no second transfer');
});

test('a waiting income becomes one transfer, the picked side being where the money came from (S1a)', async () => {
  const scenario = await twoBanks();
  const rowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-caixabank',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 120000,
    bookedOn: '2026-11-21',
  });

  const res = await acceptTransfer(scenario, { rowId, otherSide: { type: 'cash_wallet', id: 'wallet-cash' } });
  assert.equal(res.status, 200);
  const [transfer] = transfers(scenario.sqlite) as {
    from_cash_wallet_id: string;
    to_product_id: string;
    sent_at: number;
  }[];
  assert.equal(transfer!.from_cash_wallet_id, 'wallet-cash');
  assert.equal(transfer!.to_product_id, 'product-caixabank');
  // The day the bank booked it, not the day the user converted it.
  assert.equal(transfer!.sent_at, Date.parse('2026-11-21T00:00:00Z'));
  assert.deepEqual(transactionRows(scenario.sqlite), []);
});

test('an expense can pay a credit card, which is only ever a destination (S1a, S2)', async () => {
  const scenario = await twoBanks();
  const rowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
    amountCents: 20000,
  });

  const res = await acceptTransfer(scenario, { rowId, otherSide: { type: 'card', id: 'card-credit' } });
  assert.equal(res.status, 200);
  const [transfer] = transfers(scenario.sqlite) as {
    from_product_id: string;
    to_card_id: string;
    to_product_id: null;
  }[];
  assert.equal(transfer!.from_product_id, 'product-openbank');
  assert.equal(transfer!.to_card_id, 'card-credit');
  assert.equal(transfer!.to_product_id, null);
});

/** A refused conversion: the code, and nothing written — no transfer, no movement, the row still waits. */
async function rejects(
  seed: (scenario: Scenario) => string,
  otherSide: { type: 'product' | 'cash_wallet' | 'card'; id: string },
  status: number,
  code: string,
  prepare?: (scenario: Scenario) => void,
) {
  const scenario = await twoBanks();
  const rowId = seed(scenario);
  prepare?.(scenario);
  const res = await acceptTransfer(scenario, { rowId, otherSide });
  assert.equal(res.status, status, code);
  assert.equal(((await res.json()) as { code: string }).code, code);
  assert.deepEqual(transfers(scenario.sqlite), []);
  assert.deepEqual(transactionRows(scenario.sqlite), []);
  assert.deepEqual(
    rows(scenario.sqlite).map((row) => (row as { status: string }).status),
    ['pending'],
  );
}

const incomeRow = (scenario: Scenario) =>
  seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 20000,
  });

test('a card is never an origin, so an income cannot have come from one (S1a, S2)', async () => {
  await rejects(incomeRow, { type: 'card', id: 'card-credit' }, 400, 'transfer_conversion_card_origin');
});

test('a conversion is refused when its two sides are not the same money (S4)', async () => {
  // The other side is in another currency.
  await rejects(
    (scenario) =>
      seedSyncRow(scenario.sqlite, scenario.userId, { linkId: 'link-usd', externalId: 'ref-out', amountCents: 20000 }),
    { type: 'product', id: 'product-openbank' },
    400,
    'transfer_conversion_currency_mismatch',
  );

  // The account is not mapped to a product, so the row has nowhere to be booked from.
  await rejects(
    (scenario) => seedSyncRow(scenario.sqlite, scenario.userId, { linkId: 'link-unmapped', externalId: 'ref-out' }),
    { type: 'product', id: 'product-caixabank' },
    400,
    'bank_sync_row_unmapped',
  );

  // The account's own product took another currency after the fetch, so booking would use the wrong money.
  await rejects(
    (scenario) => seedSyncRow(scenario.sqlite, scenario.userId, { linkId: 'link-openbank', externalId: 'ref-out' }),
    { type: 'product', id: 'product-caixabank' },
    400,
    'bank_product_currency_mismatch',
    (scenario) => {
      scenario.sqlite.prepare('update product set currency = ? where id = ?').run('USD', 'product-openbank');
    },
  );
});

test('a row of another user is never converted (S10)', async () => {
  const scenario = await twoBanks();
  const rowId = seedSyncRow(scenario.sqlite, scenario.userId, { linkId: 'link-openbank', externalId: 'ref-out' });
  const bob = await scenario.signUp('bob@example.com');
  seedSettings(scenario.sqlite, bob.userId);

  const res = await acceptTransfer(
    scenario,
    { rowId, otherSide: { type: 'product', id: 'product-caixabank' } },
    bob.cookie,
  );
  assert.equal(res.status, 404);
  assert.equal(((await res.json()) as { code: string }).code, 'bank_sync_row_not_found');
  assert.deepEqual(transfers(scenario.sqlite), []);
});

/** The expense on Openbank and the income on CaixaBank, four days apart: the suggestion misses it. */
function farApartPair(scenario: Scenario) {
  return {
    expenseRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
      linkId: 'link-openbank',
      externalId: 'ref-out',
      amountCents: 20000,
    }),
    incomeRowId: seedSyncRow(scenario.sqlite, scenario.userId, {
      linkId: 'link-caixabank',
      externalId: 'ref-in',
      type: 'income',
      amountCents: 20000,
      bookedOn: '2026-11-24',
    }),
  };
}

/** How each row ended, for the assertions that only care about its state. */
const statuses = (scenario: Scenario) => rows(scenario.sqlite).map((row) => (row as { status: string }).status);

test('a pair more than a day apart is booked only when the user pairs it by hand (S1b)', async () => {
  const scenario = await twoBanks();
  const ids = farApartPair(scenario);

  // The one-day window is the only rule a manual pair drops: the same rows without the flag are refused.
  const refused = await acceptPair(scenario, ids);
  assert.equal(refused.status, 400);
  assert.equal(((await refused.json()) as { code: string }).code, 'bank_pair_not_suggested');
  assert.deepEqual(transfers(scenario.sqlite), []);
  assert.deepEqual(statuses(scenario), ['pending', 'pending']);

  const res = await acceptPair(scenario, { ...ids, manual: true });
  assert.equal(res.status, 200);
  const { transferId } = (await res.json()) as { transferId: string };
  assert.equal(transfers(scenario.sqlite).length, 1);
  assert.deepEqual(transactionRows(scenario.sqlite), []);
  // Both halves point at the transfer they became, so a leg arriving later can find it (S3).
  assert.deepEqual(rows(scenario.sqlite), [
    { external_id: 'ref-in', status: 'accepted', transfer_id: transferId, pair_row_id: ids.expenseRowId },
    { external_id: 'ref-out', status: 'accepted', transfer_id: transferId, pair_row_id: ids.incomeRowId },
  ]);
});

test('a manual pair still needs the same amount and the same currency (S1b, S4)', async () => {
  const scenario = await twoBanks();
  const expenseRowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
    amountCents: 20000,
  });
  const incomeRowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-caixabank',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 20001,
    bookedOn: '2026-11-24',
  });

  const res = await acceptPair(scenario, { expenseRowId, incomeRowId, manual: true });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { code: string }).code, 'bank_pair_not_suggested');
  assert.deepEqual(transfers(scenario.sqlite), []);
  assert.deepEqual(statuses(scenario), ['pending', 'pending']);

  // Another currency, four days apart, is still refused: only the window is dropped.
  const usdRowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-usd',
    externalId: 'ref-usd',
    type: 'income',
    amountCents: 20000,
    bookedOn: '2026-11-24',
  });
  const currency = await acceptPair(scenario, { expenseRowId, incomeRowId: usdRowId, manual: true });
  assert.equal(currency.status, 400);
  assert.equal(((await currency.json()) as { code: string }).code, 'bank_pair_not_suggested');
  assert.deepEqual(transfers(scenario.sqlite), []);
});

test('a row the user already recorded is never converted, and the ledger stays as it was (D3, S8)', async () => {
  const scenario = await twoBanks();
  const rowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
  });
  // The same money is already on the account, so the inbox flags this row as a duplicate.
  seedMovement(scenario.sqlite, scenario.userId, {
    id: 'movement-recorded',
    productId: 'product-openbank',
    amountCents: 4550,
    title: 'Compra',
  });
  const ledger = transactionRows(scenario.sqlite);

  const res = await acceptTransfer(scenario, { rowId, otherSide: { type: 'product', id: 'product-caixabank' } });
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as { code: string }).code, 'bank_sync_row_duplicate');
  assert.deepEqual(transfers(scenario.sqlite), []);
  assert.deepEqual(statuses(scenario), ['pending']);
  // Converting it would leave the recorded movement in the ledger and add the same money as a transfer.
  assert.deepEqual(transactionRows(scenario.sqlite), ledger);
});

test('a pair with a row the user already recorded is never booked (D3, S8)', async () => {
  const scenario = await twoBanks();
  const expenseRowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
  });
  const incomeRowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-caixabank',
    externalId: 'ref-in',
    type: 'income',
    bookedOn: '2026-11-21',
  });
  // The income half is already on the account: the pair would count the same money twice.
  seedMovement(scenario.sqlite, scenario.userId, {
    id: 'movement-recorded',
    productId: 'product-caixabank',
    type: 'income',
    amountCents: 4550,
    title: 'Compra',
    occurredAt: Date.parse('2026-11-21T12:00:00Z'),
  });
  const ledger = transactionRows(scenario.sqlite);

  const res = await acceptPair(scenario, { expenseRowId, incomeRowId });
  assert.equal(res.status, 409);
  assert.equal(((await res.json()) as { code: string }).code, 'bank_sync_row_duplicate');
  assert.deepEqual(transfers(scenario.sqlite), []);
  assert.deepEqual(statuses(scenario), ['pending', 'pending']);
  assert.deepEqual(transactionRows(scenario.sqlite), ledger);
});
