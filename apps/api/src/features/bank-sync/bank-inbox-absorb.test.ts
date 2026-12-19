import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  seedConsent,
  seedProduct,
  seedSettings,
  seedSyncRow,
  transferRows,
  transactionRows,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

// S3: the leg that arrives in a LATER sync is absorbed into the transfer that already holds the
// other one, and never booked as an income, an expense or a second transfer. S5: undoing a transfer
// that came from the inbox puts its rows back to waiting.

type Scenario = Awaited<ReturnType<typeof twoBanks>>;

type Inbox = {
  pending: number;
  groups: { bank: string; rows: { id: string; absorbedInto: { transferId: string; bank: string } | null }[] }[];
};

/** Ana with two banks mapped, one EUR product each. */
async function twoBanks() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-openbank', 'EUR');
  seedProduct(app.sqlite, ana.userId, 'product-caixabank', 'EUR');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-openbank', aspspName: 'Openbank' }, [
    { hash: 'hash-openbank', uid: 'link-openbank', productId: 'product-openbank' },
  ]);
  seedConsent(app.sqlite, ana.userId, { id: 'connection-caixabank', aspspName: 'CaixaBank' }, [
    { hash: 'hash-caixabank', uid: 'link-caixabank', productId: 'product-caixabank' },
  ]);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

/** How each waiting row ended: its state, and the transfer or the other half it points at. */
const rows = (sqlite: DatabaseSync) =>
  (
    sqlite
      .prepare('select external_id, status, transfer_id, pair_row_id from bank_sync_row order by external_id')
      .all() as Record<string, unknown>[]
  ).map((row) => ({ ...row }));

const post = (scenario: Scenario, path: string, body: unknown, cookie: string = scenario.cookie) =>
  scenario.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });

const inbox = async (scenario: Scenario) => {
  const res = await scenario.request('/api/bank-sync/inbox', { headers: { cookie: scenario.cookie } });
  assert.equal(res.status, 200);
  return (await res.json()) as Inbox;
};

const inboxRow = async (scenario: Scenario, id: string) =>
  (await inbox(scenario)).groups.flatMap((group) => group.rows).find((row) => row.id === id) ?? null;

const pendingCount = async (scenario: Scenario) => {
  const res = await scenario.request('/api/bank-sync/inbox/count', { headers: { cookie: scenario.cookie } });
  assert.equal(res.status, 200);
  return ((await res.json()) as { pending: number }).pending;
};

/** Books the expense that left Openbank as a transfer towards CaixaBank, whose leg has not arrived. */
async function bookedTowardsCaixaBank(scenario: Scenario, amountCents = 20000) {
  const rowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
    amountCents,
  });
  const res = await post(scenario, '/api/bank-sync/inbox/accept-transfer', {
    rowId,
    otherSide: { type: 'product', id: 'product-caixabank' },
  });
  assert.equal(res.status, 200);
  return ((await res.json()) as { transferId: string }).transferId;
}

/** The leg that arrives in a later sync, on the account the money reached. */
const lateLeg = (scenario: Scenario, over: { externalId?: string; linkId?: string; amountCents?: number } = {}) =>
  seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: over.linkId ?? 'link-caixabank',
    externalId: over.externalId ?? 'ref-in',
    type: 'income',
    amountCents: over.amountCents ?? 20000,
    bookedOn: '2026-11-21',
  });

test('the leg that arrives later is absorbed into the transfer, with no second transfer and no movement (S3)', async () => {
  const scenario = await twoBanks();
  const transferId = await bookedTowardsCaixaBank(scenario);
  const ledger = transactionRows(scenario.sqlite);

  // The other leg arrives in a LATER sync, so nothing suggests a pair anymore: it waits on its own.
  const rowId = lateLeg(scenario);

  // The inbox reads it as the other leg of the transfer it already holds.
  assert.deepEqual((await inboxRow(scenario, rowId))?.absorbedInto, { transferId, bank: 'Openbank' });

  const res = await post(scenario, '/api/bank-sync/inbox/accept-into-transfer', { rowId, transferId });
  assert.equal(res.status, 200);

  // Both rows point at the ONE transfer that existed, and nothing was booked into the ledger.
  assert.deepEqual(rows(scenario.sqlite), [
    { external_id: 'ref-in', status: 'accepted', transfer_id: transferId, pair_row_id: null },
    { external_id: 'ref-out', status: 'accepted', transfer_id: transferId, pair_row_id: null },
  ]);
  assert.equal(transferRows(scenario.sqlite).length, 1, 'a second transfer would count the money twice');
  assert.deepEqual(transactionRows(scenario.sqlite), ledger);
  assert.equal(await pendingCount(scenario), 0, 'the row leaves the inbox like any accepted row');
});

test('a late row that does not match the transfer is refused and stays waiting (S3)', async () => {
  const scenario = await twoBanks();
  const transferId = await bookedTowardsCaixaBank(scenario);
  const ledger = transactionRows(scenario.sqlite);

  const otherAmount = lateLeg(scenario, { externalId: 'ref-amount', amountCents: 20001 });
  // The transfer already sent money from Openbank, so a second expense is not its other leg.
  const sameType = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-caixabank',
    externalId: 'ref-same-type',
    amountCents: 20000,
    bookedOn: '2026-11-21',
  });
  // Nor is a row on the very account the money left.
  const sameAccount = lateLeg(scenario, { externalId: 'ref-same-account', linkId: 'link-openbank' });

  for (const rowId of [otherAmount, sameType, sameAccount]) {
    const res = await post(scenario, '/api/bank-sync/inbox/accept-into-transfer', { rowId, transferId });
    assert.equal(res.status, 400);
    assert.equal(((await res.json()) as { code: string }).code, 'bank_sync_row_transfer_mismatch');
    // Nothing offered it as the leg of a transfer, and it is still waiting.
    assert.equal((await inboxRow(scenario, rowId))?.absorbedInto, null);
  }

  assert.deepEqual(
    (rows(scenario.sqlite) as { external_id: string; status: string }[]).map((row) => [row.external_id, row.status]),
    [
      ['ref-amount', 'pending'],
      ['ref-out', 'accepted'],
      ['ref-same-account', 'pending'],
      ['ref-same-type', 'pending'],
    ],
  );
  assert.equal(transferRows(scenario.sqlite).length, 1);
  assert.deepEqual(transactionRows(scenario.sqlite), ledger);
});

test('undoing an inbox transfer deletes it, puts its rows back to waiting, and leaves the ledger as it was (S5)', async () => {
  const scenario = await twoBanks();
  // The two legs of one transfer between the two accounts, booked from the inbox.
  const expenseRowId = seedSyncRow(scenario.sqlite, scenario.userId, {
    linkId: 'link-openbank',
    externalId: 'ref-out',
    amountCents: 20000,
  });
  const incomeRowId = lateLeg(scenario);
  const booked = await post(scenario, '/api/bank-sync/inbox/accept-pair', { expenseRowId, incomeRowId });
  assert.equal(booked.status, 200);
  const { transferId } = (await booked.json()) as { transferId: string };
  const ledger = transactionRows(scenario.sqlite);
  assert.equal(await pendingCount(scenario), 0);

  const res = await scenario.request(`/api/bank-sync/inbox/transfer/${transferId}/undo`, {
    method: 'POST',
    headers: { cookie: scenario.cookie },
  });
  assert.equal(res.status, 200);

  // The transfer is gone and both rows wait again, or the money would vanish from both sides.
  assert.deepEqual(transferRows(scenario.sqlite), []);
  assert.deepEqual(rows(scenario.sqlite), [
    { external_id: 'ref-in', status: 'pending', transfer_id: null, pair_row_id: null },
    { external_id: 'ref-out', status: 'pending', transfer_id: null, pair_row_id: null },
  ]);
  assert.deepEqual(transactionRows(scenario.sqlite), ledger);
  assert.equal(await pendingCount(scenario), 2, 'both halves are back in the inbox');
});

test('another user never absorbs a row nor undoes a transfer (S10)', async () => {
  const scenario = await twoBanks();
  const transferId = await bookedTowardsCaixaBank(scenario);
  const rowId = lateLeg(scenario);
  const bob = await scenario.signUp('bob@example.com');
  seedSettings(scenario.sqlite, bob.userId);

  const absorb = await post(scenario, '/api/bank-sync/inbox/accept-into-transfer', { rowId, transferId }, bob.cookie);
  assert.equal(absorb.status, 404);
  assert.equal(((await absorb.json()) as { code: string }).code, 'bank_sync_row_not_found');

  const undo = await scenario.request(`/api/bank-sync/inbox/transfer/${transferId}/undo`, {
    method: 'POST',
    headers: { cookie: bob.cookie },
  });
  assert.equal(undo.status, 404);
  assert.equal(((await undo.json()) as { code: string }).code, 'transfer_not_found');

  // Ana's transfer and her waiting leg are exactly where they were.
  assert.equal(transferRows(scenario.sqlite).length, 1);
  assert.deepEqual(
    (rows(scenario.sqlite) as { external_id: string; status: string }[]).map((row) => [row.external_id, row.status]),
    [
      ['ref-in', 'pending'],
      ['ref-out', 'accepted'],
    ],
  );
});

test('undo refuses a transfer that did not come from the inbox, and one that does not exist (S5)', async () => {
  const scenario = await twoBanks();
  // A transfer the user recorded by hand: it has no waiting row behind it.
  scenario.sqlite
    .prepare(
      `insert into transfer (id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency,
        received_amount_cents, received_currency, sent_at, created_at)
        values ('transfer-by-hand', ?, 'product-openbank', 'product-caixabank', 20000, 'EUR', 20000, 'EUR', 1, 1)`,
    )
    .run(scenario.userId);

  const notFromInbox = await scenario.request('/api/bank-sync/inbox/transfer/transfer-by-hand/undo', {
    method: 'POST',
    headers: { cookie: scenario.cookie },
  });
  assert.equal(notFromInbox.status, 409);
  assert.equal(((await notFromInbox.json()) as { code: string }).code, 'transfer_not_from_inbox');
  // Nothing moved: the transfer the user recorded is still there.
  assert.equal(transferRows(scenario.sqlite).length, 1);

  const missing = await scenario.request('/api/bank-sync/inbox/transfer/nothing-here/undo', {
    method: 'POST',
    headers: { cookie: scenario.cookie },
  });
  assert.equal(missing.status, 404);
  assert.equal(((await missing.json()) as { code: string }).code, 'transfer_not_found');
});
