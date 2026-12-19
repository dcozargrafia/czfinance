import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import {
  BANK_KEY,
  connectCredentials,
  json,
  linkWindows,
  movementOf,
  seedConsent,
  seedProduct,
  stubProvider,
  syncRows,
  transactionsPage,
} from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';

const { syncBankAccounts } = await import('./sync-bank-accounts.ts');

// S5/S9: what one user's sync fetches, what it stores, and what a second fetch does not repeat.

const NOW = new Date('2026-11-30T13:17:00Z');

/** A user with a credential and one live consent whose account is mapped. */
async function mappedUser(links = [{ hash: 'hash-a', uid: 'uid-a', productId: 'product-eur' }]) {
  const app = createTestApp({ BANK_CREDENTIALS_KEY: BANK_KEY });
  const { userId, cookie } = await app.signUp();
  seedProduct(app.sqlite, userId, 'product-eur', 'EUR');
  await connectCredentials(app.request, cookie);
  seedConsent(app.sqlite, userId, { id: 'connection-1' }, links);
  return { ...app, userId };
}

test('the first fetch stores its movements in the inbox and opens the window at 90 days (S5)', async () => {
  const { db, sqlite, userId } = await mappedUser();
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? transactionsPage([
          movementOf(),
          movementOf({
            entry_reference: 'ref-2',
            credit_debit_indicator: 'CRDT',
            transaction_amount: { amount: '1200.00', currency: 'EUR' },
            booking_date: '2026-11-21',
            remittance_information: ['Nómina'],
            creditor: { name: 'Acme SL' },
          }),
        ])
      : json({ error: 'UNEXPECTED' }, 418),
  );
  try {
    const result = await syncBankAccounts(db, userId, BANK_KEY, NOW);

    assert.equal(result.links, 1);
    assert.deepEqual(
      syncRows(sqlite).map((row) => [row.external_id, row.type, row.amount_cents, row.booked_on, row.status]),
      [
        ['ref-1', 'expense', 4550, '2026-11-20', 'pending'],
        ['ref-2', 'income', 120000, '2026-11-21', 'pending'],
      ],
    );
    assert.equal(syncRows(sqlite)[0]!.title, 'Compra');
    assert.equal(syncRows(sqlite)[1]!.description, 'Acme SL');
    assert.deepEqual(linkWindows(sqlite), { 'uid-a': '2026-11-21' });
    assert.equal(provider.of('/accounts/uid-a/transactions')[0]!.query.date_from, '2026-09-01');
  } finally {
    provider.restore();
  }
});

test('a second fetch repeats nothing, keeps a dismissed row dismissed, and asks from five days back (S5)', async () => {
  const { db, sqlite, userId } = await mappedUser();
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? transactionsPage([movementOf()])
      : json({ error: 'UNEXPECTED' }, 418),
  );
  try {
    await syncBankAccounts(db, userId, BANK_KEY, NOW);
    sqlite.prepare(`UPDATE bank_sync_row SET status = 'dismissed'`).run();
    await syncBankAccounts(db, userId, BANK_KEY, NOW);

    assert.equal(syncRows(sqlite).length, 1, 'the same movement is one row');
    assert.equal(syncRows(sqlite)[0]!.status, 'dismissed', 'a re-fetch never resurrects a dismissed row');
    assert.deepEqual(
      provider.of('/accounts/uid-a/transactions').map((call) => call.query.date_from),
      ['2026-09-01', '2026-11-15'],
    );
  } finally {
    provider.restore();
  }
});

test('a movement that carries both ids is one row, keyed by the entry reference (S8)', async () => {
  const { db, sqlite, userId } = await mappedUser();
  const both = movementOf({ entry_reference: 'ref-1', transaction_id: 'tx-1' });
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions' ? transactionsPage([both]) : json({ error: 'UNEXPECTED' }, 418),
  );
  try {
    await syncBankAccounts(db, userId, BANK_KEY, NOW);
    await syncBankAccounts(db, userId, BANK_KEY, NOW);
    assert.deepEqual(
      syncRows(sqlite).map((row) => row.external_id),
      ['ref-1'],
    );
  } finally {
    provider.restore();
  }
});

test('a row without an id and a row in another currency are counted in the log, never stored (S8)', async () => {
  const { db, sqlite, userId } = await mappedUser();
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? transactionsPage([
          movementOf(),
          movementOf({
            entry_reference: null,
            transaction_id: null,
            transaction_amount: { amount: '9.00', currency: 'EUR' },
          }),
          movementOf({ entry_reference: 'ref-usd', transaction_amount: { amount: '9.00', currency: 'USD' } }),
        ])
      : json({ error: 'UNEXPECTED' }, 418),
  );
  const log = mock.method(console, 'error', () => {});
  try {
    await syncBankAccounts(db, userId, BANK_KEY, NOW);
    const events = log.mock.calls.map((call) => JSON.parse(String(call.arguments[0])) as Record<string, unknown>);
    mock.restoreAll();
    assert.deepEqual(
      syncRows(sqlite).map((row) => row.external_id),
      ['ref-1'],
    );
    const skipped = events.find((event) => event.event === 'bank_sync.rows_skipped');
    assert.deepEqual([skipped?.withoutId, skipped?.otherCurrency, skipped?.notBooked], [1, 1, 0]);
  } finally {
    provider.restore();
  }
});

test('a sync follows the continuation key, and one statement takes a page bigger than D1 binds allow (S9)', async () => {
  const { db, sqlite, userId } = await mappedUser();
  const page = Array.from({ length: 60 }, (_, index) =>
    movementOf({ entry_reference: `ref-${index}`, booking_date: '2026-11-20' }),
  );
  const provider = stubProvider((call) =>
    call.path === '/accounts/uid-a/transactions'
      ? call.query.continuation_key === undefined
        ? transactionsPage(page, 'page-2')
        : transactionsPage([movementOf({ entry_reference: 'ref-last', booking_date: '2026-11-18' })])
      : json({ error: 'UNEXPECTED' }, 418),
  );
  try {
    await syncBankAccounts(db, userId, BANK_KEY, NOW);

    assert.equal(syncRows(sqlite).length, 61, '60 rows of the first page and the one after the key');
    assert.deepEqual(
      provider.of('/accounts/uid-a/transactions').map((call) => call.query.continuation_key),
      [undefined, 'page-2'],
    );
    assert.equal(linkWindows(sqlite)['uid-a'], '2026-11-20');
  } finally {
    provider.restore();
  }
});
