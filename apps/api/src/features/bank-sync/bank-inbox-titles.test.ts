import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { seedConsent, seedProduct, seedSettings, seedSyncRow } from '../../test/bank-sync-provider.ts';
import { createTestApp } from '../../test/app.ts';

// Readable titles in the inbox (issue #131): a row is booked with the title chosen for it, the
// bank's text stays beside it, the inbox proposes the title the user gave the same merchant, and
// the category suggestion is the same whether the title was renamed or not.

type InboxRow = { id: string; title: string | null; suggestedTitle: string | null; suggestedCategoryId: string | null };
type Inbox = { groups: { rows: InboxRow[] }[] };

const STATEMENT = 'PAGO MOVIL EN MERCADONA HOSPI, VALENCIA ES, TARJ. :*802518';

async function user() {
  const app = createTestApp();
  const ana = await app.signUp();
  seedSettings(app.sqlite, ana.userId);
  seedProduct(app.sqlite, ana.userId, 'product-eur', 'EUR');
  seedConsent(app.sqlite, ana.userId, { id: 'connection-1', aspspName: 'Openbank' }, [
    { hash: 'hash-main', uid: 'link-main', productId: 'product-eur' },
  ]);
  app.sqlite
    .prepare(
      `INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('groceries', ?, 'Groceries', 'expense', 1)`,
    )
    .run(ana.userId);
  return { ...app, userId: ana.userId, cookie: ana.cookie };
}

async function inbox(request: ReturnType<typeof createTestApp>['request'], cookie: string) {
  const res = await request('/api/bank-sync/inbox', { headers: { cookie } });
  assert.equal(res.status, 200);
  const view = (await res.json()) as Inbox;
  return new Map(view.groups.flatMap((group) => group.rows).map((row) => [row.id, row]));
}

async function accept(
  request: ReturnType<typeof createTestApp>['request'],
  cookie: string,
  body: { rowIds: string[]; titles?: Record<string, string>; categoryIds?: Record<string, string> },
) {
  return request('/api/bank-sync/inbox/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
}

const booked = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(`select external_id, title, statement_title from "transaction" order by external_id`)
    .all()
    .map((row) => ({ ...row }));

test('accepting books each row with the title chosen for it, and the rest with the bank text', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const renamed = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a', title: STATEMENT });
  const kept = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-b', title: 'RECIBO LUZ' });

  const res = await accept(request, cookie, { rowIds: [renamed, kept], titles: { [renamed]: 'Mercadona' } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { accepted: 2, settledIncomes: [], skipped: [] });
  assert.deepEqual(booked(sqlite), [
    { external_id: 'ref-a', title: 'Mercadona', statement_title: STATEMENT },
    { external_id: 'ref-b', title: 'RECIBO LUZ', statement_title: 'RECIBO LUZ' },
  ]);
});

test('a row the bank sent without a title can be named, and its statement text stays empty', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const row = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-a',
    title: null,
    description: 'Mercadona S.A.',
  });

  const res = await accept(request, cookie, { rowIds: [row], titles: { [row]: 'Mercadona' } });
  assert.equal(res.status, 200);
  assert.deepEqual(booked(sqlite), [{ external_id: 'ref-a', title: 'Mercadona', statement_title: '' }]);
});

test('a title longer than a movement holds is refused', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const row = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a' });
  const res = await accept(request, cookie, { rowIds: [row], titles: { [row]: 'x'.repeat(121) } });
  assert.equal(res.status, 400);
  assert.equal(booked(sqlite).length, 0);
});

test('a pending row of a merchant the user renamed is proposed that title; a new merchant keeps the bank text', async () => {
  const { request, cookie, sqlite, userId } = await user();
  const first = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a', title: STATEMENT });
  await accept(request, cookie, { rowIds: [first], titles: { [first]: 'Mercadona' } });

  const known = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-b',
    bookedOn: '2026-11-27',
    title: 'PAGO MOVIL EN MERCADONA HOSPI, VALENCIA ES, TARJ. :*114477',
  });
  const unknown = seedSyncRow(sqlite, userId, {
    linkId: 'link-main',
    externalId: 'ref-c',
    bookedOn: '2026-11-27',
    title: 'COMPRA IKEA VALENCIA',
  });

  const rows = await inbox(request, cookie);
  assert.equal(rows.get(known)!.suggestedTitle, 'Mercadona');
  assert.equal(rows.get(known)!.title, 'PAGO MOVIL EN MERCADONA HOSPI, VALENCIA ES, TARJ. :*114477');
  assert.equal(rows.get(unknown)!.suggestedTitle, null);
  assert.equal(rows.get(unknown)!.title, 'COMPRA IKEA VALENCIA');
});

test('another user’s renames never suggest a title (ownership)', async () => {
  const { request, cookie, sqlite, userId, signUp } = await user();
  const bea = await signUp('bea@example.com', 'password1234', 'Bea');
  seedSettings(sqlite, bea.userId);
  seedProduct(sqlite, bea.userId, 'product-bea', 'EUR');
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, statement_title, occurred_at)
       VALUES ('bea-1', ?, 'expense', 100, 'EUR', 'product-bea', 'groceries', 'Mercadona', ?, 1)`,
    )
    .run(bea.userId, STATEMENT);
  const pending = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a', title: STATEMENT });

  assert.equal((await inbox(request, cookie)).get(pending)!.suggestedTitle, null);
});

test('the category suggestion is the same whether the earlier movement was renamed or not', async () => {
  const suggestionAfter = async (titles: Record<string, string> | undefined) => {
    const { request, cookie, sqlite, userId } = await user();
    const first = seedSyncRow(sqlite, userId, { linkId: 'link-main', externalId: 'ref-a', title: STATEMENT });
    await accept(request, cookie, {
      rowIds: [first],
      categoryIds: { [first]: 'groceries' },
      titles: titles ? { [first]: titles.name! } : undefined,
    });
    const pending = seedSyncRow(sqlite, userId, {
      linkId: 'link-main',
      externalId: 'ref-b',
      bookedOn: '2026-11-27',
      title: STATEMENT,
    });
    return (await inbox(request, cookie)).get(pending)!.suggestedCategoryId;
  };

  assert.equal(await suggestionAfter(undefined), 'groceries');
  assert.equal(await suggestionAfter({ name: 'Mercadona' }), 'groceries');
});
