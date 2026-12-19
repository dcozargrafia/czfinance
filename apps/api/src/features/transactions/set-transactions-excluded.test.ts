import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';

const onboard = async (app: ReturnType<typeof createTestApp>, cookie: string) => {
  const res = await app.request('/api/onboarding', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      country: 'co',
      locale: 'en',
      timezone: 'America/Bogota',
      primaryCurrency: 'COP',
      currencies: [],
    }),
  });
  assert.equal(res.status, 201);
};

const setup = async () => {
  const app = createTestApp();
  const ana = await app.signUp();
  const bob = await app.signUp('bob@example.com');
  await onboard(app, ana.cookie);
  await onboard(app, bob.cookie);
  const dataOf = (userId: string) => {
    const wallet = app.sqlite.prepare('SELECT id FROM cash_wallet WHERE user_id = ?').get(userId) as { id: string };
    const category = app.sqlite
      .prepare("SELECT id FROM category WHERE user_id = ? AND kind = 'expense' LIMIT 1")
      .get(userId) as { id: string };
    return { walletId: wallet.id, categoryId: category.id };
  };
  const insertTransaction = (
    id: string,
    userId: string,
    data: { walletId: string; categoryId: string },
    transferId: string | null = null,
  ) =>
    app.sqlite
      .prepare(
        `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, cash_wallet_id, category_id, transfer_id, occurred_at, created_at)
         VALUES (?, ?, 'expense', 100, 'COP', ?, ?, ?, 1, 1)`,
      )
      .run(id, userId, data.walletId, data.categoryId, transferId);
  return { ...app, ana, bob, anaData: dataOf(ana.userId), bobData: dataOf(bob.userId), insertTransaction };
};

const post = (app: ReturnType<typeof createTestApp>, cookie: string, body: unknown) =>
  app.request('/api/transactions/exclusion', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });

test('the bulk endpoint updates only own rows without a transfer and counts them across D1 chunks', async (t) => {
  const app = await setup();
  t.after(() => app.sqlite.close());
  const ownIds = Array.from({ length: 150 }, (_, index) => `own-${index}`);
  for (const id of ownIds) app.insertTransaction(id, app.ana.userId, app.anaData);
  app.sqlite
    .prepare(
      `INSERT INTO transfer (id, user_id, from_cash_wallet_id, to_cash_wallet_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, created_at)
       VALUES ('transfer-1', ?, ?, ?, 100, 'COP', 100, 'COP', 1, 1)`,
    )
    .run(app.ana.userId, app.anaData.walletId, app.anaData.walletId);
  app.insertTransaction('fee', app.ana.userId, app.anaData, 'transfer-1');
  app.insertTransaction('foreign', app.bob.userId, app.bobData);

  const res = await post(app, app.ana.cookie, {
    ids: [...ownIds, 'fee', 'foreign', 'unknown'],
    excluded: true,
  });

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { updated: 150 });
  const flags = app.sqlite.prepare('SELECT id, excluded FROM "transaction"').all() as Array<{
    id: string;
    excluded: number;
  }>;
  const byId = new Map(flags.map((row) => [row.id, row.excluded]));
  assert.ok(ownIds.every((id) => byId.get(id) === 1));
  assert.equal(byId.get('fee'), 0);
  assert.equal(byId.get('foreign'), 0);
});

test('the bulk endpoint rejects an empty list or more than 200 ids and changes nothing', async (t) => {
  const app = await setup();
  t.after(() => app.sqlite.close());
  app.insertTransaction('keep', app.ana.userId, app.anaData);

  const empty = await post(app, app.ana.cookie, { ids: [], excluded: true });
  assert.equal(empty.status, 400);
  assert.equal(((await empty.json()) as { code: string }).code, 'invalid_input');

  const tooMany = await post(app, app.ana.cookie, {
    ids: ['keep', ...Array.from({ length: 200 }, (_, index) => `other-${index}`)],
    excluded: true,
  });
  assert.equal(tooMany.status, 400);
  assert.equal(((await tooMany.json()) as { code: string }).code, 'invalid_input');

  const flag = app.sqlite.prepare('SELECT excluded FROM "transaction" WHERE id = ?').get('keep') as {
    excluded: number;
  };
  assert.equal(flag.excluded, 0);
});
