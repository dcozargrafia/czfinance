import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { seedConsent, seedProduct, seedSettings, seedSyncRow } from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

// Bank inbox contacts (issue #79): the inbox proposes the contact the user gave earlier movements
// of the same counterparty, and accepts the contact chosen for each row.

type InboxRow = { id: string; suggestedCounterpartyId: string | null };
type Inbox = { groups: { rows: InboxRow[] }[] };

function seedCategory(sqlite: DatabaseSync, userId: string, id: string) {
  sqlite
    .prepare(`INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, ?, 'expense', 1)`)
    .run(id, userId, id);
}

function seedContact(sqlite: DatabaseSync, userId: string, id: string, name = id) {
  sqlite
    .prepare(`INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES (?, ?, ?, 'business', 1)`)
    .run(id, userId, name);
}

/** A bank movement the user accepted earlier, carrying `counterpartyId`. */
function seedAccepted(
  sqlite: DatabaseSync,
  userId: string,
  linkId: string,
  movement: { counterpartyId: string; description: string | null; title?: string; type?: 'income' | 'expense' },
) {
  const transactionId = crypto.randomUUID();
  const type = movement.type ?? 'expense';
  const title = movement.title ?? 'COMPRA TARJ 1234';
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, counterparty_id, title, description, occurred_at) VALUES (?, ?, ?, 1000, 'EUR', 'product-eur', 'groceries', ?, ?, ?, ?)`,
    )
    .run(
      transactionId,
      userId,
      type,
      movement.counterpartyId,
      title,
      movement.description,
      Date.parse('2026-11-01T12:00:00Z'),
    );
  seedSyncRow(sqlite, userId, {
    linkId,
    externalId: `ref-${transactionId}`,
    type,
    bookedOn: '2026-11-01',
    title,
    description: movement.description,
    status: 'accepted',
    transactionId,
  });
  return transactionId;
}

/** Ana with one mapped EUR account, a category and her Mercadona contact. */
async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur', 'EUR');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-1', aspspName: 'Openbank' }, [
    { hash: 'hash-main', uid: 'link-main', productId: 'product-eur' },
  ]);
  seedCategory(app.sqlite, ana.userId, 'groceries');
  seedContact(app.sqlite, ana.userId, 'mercadona', 'Mercadona');
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

async function inboxRows(request: ReturnType<typeof createTestApp>['request'], cookie: string) {
  const res = await request('/api/bank-sync/inbox', { headers: { cookie } });
  assert.equal(res.status, 200);
  const inbox = (await res.json()) as Inbox;
  return new Map(inbox.groups.flatMap((group) => group.rows).map((row) => [row.id, row.suggestedCounterpartyId]));
}

test('a pending row gets the contact of earlier accepted movements of the same counterparty', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedAccepted(sqlite, userId, 'link-main', { counterpartyId: 'mercadona', description: 'Mercadona S.A.' });
  const known = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-new',
    description: 'MERCADONA s.a.',
  });
  const unknown = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-ikea', description: 'Ikea' });

  const rows = await inboxRows(request, cookie);
  assert.equal(rows.get(known), 'mercadona');
  assert.equal(rows.get(unknown), null, 'a new counterparty gets no suggestion');
});

test('the suggestion follows the contact the movement carries today, after an edit', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedContact(sqlite, userId, 'bar-pepe', 'Bar Pepe');
  const movement = seedAccepted(sqlite, userId, 'link-main', { counterpartyId: 'mercadona', description: 'Bar Pepe' });
  sqlite.prepare(`UPDATE "transaction" SET counterparty_id = 'bar-pepe' WHERE id = ?`).run(movement);
  const pending = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-new', description: 'Bar Pepe' });

  assert.equal((await inboxRows(request, cookie)).get(pending), 'bar-pepe');
});

test('another user’s history never suggests a contact (ownership)', async () => {
  const { request, cookie, sqlite, signUp, userId } = await user();
  const bea = await signUp('bea@example.com', 'password123', 'Bea');
  seedProduct(sqlite, bea.userId, 'product-bea', 'EUR');
  seedConsent(sqlite, bea.userId, { id: 'connection-bea', aspspName: 'Openbank' }, [
    { hash: 'hash-bea', uid: 'link-bea', productId: 'product-bea' },
  ]);
  seedCategory(sqlite, bea.userId, 'bea-groceries');
  seedContact(sqlite, bea.userId, 'bea-mercadona');
  seedAccepted(sqlite, bea.userId, 'link-bea', { counterpartyId: 'bea-mercadona', description: 'Mercadona S.A.' });
  const pending = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-new',
    description: 'Mercadona S.A.',
  });

  assert.equal((await inboxRows(request, cookie)).get(pending), null);
});

test('a row the inbox pairs into a transfer gets no contact', async () => {
  const { request, cookie, sqlite, userId } = await user();
  seedConsent(sqlite, userId, { id: 'connection-2', aspspName: 'CaixaBank' }, [
    { hash: 'hash-savings', uid: 'link-savings', productId: 'product-eur' },
  ]);
  seedAccepted(sqlite, userId, 'link-main', { counterpartyId: 'mercadona', description: 'Ana' });
  const leaving = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-out',
    amountCents: 20000,
    description: 'Ana',
  });
  const arriving = seedSyncRow(sqlite, userId, {
    linkId: 'link-savings',
    externalId: 'ref-in',
    type: 'income',
    amountCents: 20000,
    description: 'Ana',
  });

  const rows = await inboxRows(request, cookie);
  assert.equal(rows.get(leaving), null);
  assert.equal(rows.get(arriving), null);
});

async function accept(
  request: ReturnType<typeof createTestApp>['request'],
  cookie: string,
  body: { rowIds: string[]; counterpartyIds?: Record<string, string> },
) {
  return request('/api/bank-sync/inbox/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

/** Each booked movement's bank id and contact, in bank id order. */
const bookedContacts = (sqlite: DatabaseSync) =>
  (
    sqlite
      .prepare(
        `select external_id, counterparty_id from "transaction" where external_id is not null order by external_id`,
      )
      .all() as { external_id: string; counterparty_id: string | null }[]
  ).map((row) => [row.external_id, row.counterparty_id]);

test('accepting books each row with the contact chosen for it, and the rest with none', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const chosen = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a' });
  const unchosen = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-b', amountCents: 300 });

  const res = await accept(request, cookie, { rowIds: [chosen, unchosen], counterpartyIds: { [chosen]: 'mercadona' } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { accepted: 2, skipped: [] });
  assert.deepEqual(bookedContacts(sqlite), [
    ['ref-a', 'mercadona'],
    ['ref-b', null],
  ]);
});

test('another user’s contact is refused exactly like one that does not exist, and books nothing (ownership)', async () => {
  const { request, cookie, sqlite, userId, signUp } = await user();
  const bea = await signUp('bea@example.com', 'password123', 'Bea');
  seedContact(sqlite, bea.userId, 'bea-mercadona', 'Mercadona');
  const row = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a' });

  const foreign = await accept(request, cookie, { rowIds: [row], counterpartyIds: { [row]: 'bea-mercadona' } });
  const missing = await accept(request, cookie, { rowIds: [row], counterpartyIds: { [row]: 'no-such-contact' } });
  assert.equal(foreign.status, 404);
  assert.equal(missing.status, 404);
  assert.deepEqual(await foreign.json(), await missing.json());
  assert.equal(bookedContacts(sqlite).length, 0);
  assert.equal(
    (sqlite.prepare(`select status from bank_sync_row where id = ?`).get(row) as { status: string }).status,
    'pending',
  );
});
