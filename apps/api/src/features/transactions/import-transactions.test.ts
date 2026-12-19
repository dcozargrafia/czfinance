import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';
import type { McpContext } from '../../shared/mcp-context.ts';
import { dayOf, dayWindow, duplicateFlags, instantOfDay, type MovementFingerprint } from './duplicate.ts';
import type { ImportTransactionsCommand } from './import-transactions.ts';

const { createDb } = await import('../../db.ts');
const { importTransactions, importTransactionsInput } = await import('./import-transactions.ts');
const { transactionTools } = await import('./transactions.tools.ts');

const BOGOTA = 'America/Bogota';
const TOKYO = 'Asia/Tokyo';

const USER_B = 'user-2';

/** The internal command the bank sync sends: the public input plus the bank's movement id per row. */
const command = (rows: ImportTransactionsCommand['rows'], dryRun: boolean): ImportTransactionsCommand => ({
  source: { type: 'product', id: 'product-1' },
  rows,
  dryRun,
});

const statementRow = (over: Partial<ImportTransactionsCommand['rows'][number]> = {}) => ({
  type: 'expense' as const,
  amount: 45000.5,
  occurredAt: '2026-10-21',
  title: 'Exito',
  ...over,
});

/** The bank ids the user has stored, in order: null for the rows that carry none. */
const storedExternalIds = (sqlite: ReturnType<typeof openTestDb>['sqlite'], userId = USER_ID) =>
  (
    sqlite
      .prepare('SELECT external_id FROM "transaction" WHERE user_id = ? ORDER BY external_id')
      .all(userId) as Array<{
      external_id: string | null;
    }>
  ).map((row) => row.external_id);

const row = (over: Partial<MovementFingerprint> = {}): MovementFingerprint => ({
  type: 'expense',
  amountCents: 4500050,
  occurredAt: instantOfDay(BOGOTA, '2026-10-21'),
  title: null,
  description: null,
  ...over,
});

test('a movement dated the 21 lands on the 21 in the timezone of the user', () => {
  const bogota = instantOfDay(BOGOTA, '2026-10-21');
  assert.equal(dayOf(BOGOTA, bogota), '2026-10-21');
  const tokyo = instantOfDay(TOKYO, '2026-10-21');
  assert.equal(dayOf(TOKYO, tokyo), '2026-10-21');
  // The instant is not the UTC midnight, which in Bogotá is the day before.
  assert.notEqual(bogota.toISOString(), '2026-10-21T00:00:00.000Z');
});

test('the window the import reads covers the local days of the batch', () => {
  const window = dayWindow(BOGOTA, [instantOfDay(BOGOTA, '2026-10-21')]);
  assert.equal(window.start.toISOString(), '2026-10-21T05:00:00.000Z');
  assert.equal(window.end.toISOString(), '2026-10-22T05:00:00.000Z');

  const two = dayWindow(BOGOTA, [instantOfDay(BOGOTA, '2026-10-20'), instantOfDay(BOGOTA, '2026-10-22')]);
  assert.equal(two.start.toISOString(), '2026-10-20T05:00:00.000Z');
  assert.equal(two.end.toISOString(), '2026-10-23T05:00:00.000Z');
});

test('two movements of the same amount and day with different titles are both imported', () => {
  const verdicts = duplicateFlags([row({ title: 'Exito' }), row({ title: 'Carulla' })], [], BOGOTA);
  assert.deepEqual(
    verdicts.map((verdict) => verdict.duplicate),
    [false, false],
  );
});

test('two rows of the same batch without a title are not dropped in silence', () => {
  const verdicts = duplicateFlags([row(), row()], [], BOGOTA);
  assert.deepEqual(
    verdicts.map((verdict) => verdict.duplicate),
    [false, false],
  );
  // The second one only looks like the first: the preview shows it and the user decides.
  assert.deepEqual(
    verdicts.map((verdict) => verdict.possible),
    [false, true],
  );
});

test('importing the same statement twice creates nothing the second time', () => {
  const statement = [row({ title: 'Exito' }), row({ title: 'Carulla' })];
  const verdicts = duplicateFlags(statement, statement, BOGOTA);
  assert.deepEqual(
    verdicts.map((verdict) => verdict.duplicate),
    [true, true],
  );
});

for (const dryRun of [true, false]) {
  test(`an external id already recorded is a duplicate in ${dryRun ? 'preview' : 'commit'}`, async (t) => {
    const { sqlite, d1 } = openTestDb();
    t.after(() => sqlite.close());
    seedCardUser(sqlite);
    const db = createDb(d1);

    await importTransactions(db, USER_ID, 'en', command([statementRow({ externalId: 'ref-1' })], false));

    // Another day, amount and title: the bank's id alone says it is the same movement.
    const input = command(
      [statementRow({ externalId: 'ref-1', amount: 10, occurredAt: '2026-12-01', title: 'Carulla' })],
      dryRun,
    );
    const result = await importTransactions(db, USER_ID, 'en', input);

    assert.equal(result.rows[0]?.duplicate, true);
    // A preview writes nothing, so it reports nothing skipped: the row carries the verdict.
    assert.deepEqual({ created: result.created, skipped: result.skipped }, { created: 0, skipped: dryRun ? 0 : 1 });
    assert.deepEqual(storedExternalIds(sqlite), ['ref-1']);
  });

  test(`an external id repeated in one batch creates one movement in ${dryRun ? 'preview' : 'commit'}`, async (t) => {
    const { sqlite, d1 } = openTestDb();
    t.after(() => sqlite.close());
    seedCardUser(sqlite);

    const result = await importTransactions(
      createDb(d1),
      USER_ID,
      'en',
      command([statementRow({ externalId: 'ref-1' }), statementRow({ externalId: 'ref-1' })], dryRun),
    );

    assert.deepEqual(
      result.rows.map((row) => row.duplicate),
      [false, true],
    );
    assert.deepEqual(
      { created: result.created, skipped: result.skipped },
      { created: dryRun ? 0 : 1, skipped: dryRun ? 0 : 1 },
    );
    assert.deepEqual(storedExternalIds(sqlite), dryRun ? [] : ['ref-1']);
  });

  test(`101 distinct categories fit the D1 bind limit in ${dryRun ? 'preview' : 'commit'}`, async (t) => {
    const { sqlite, d1 } = openTestDb();
    t.after(() => sqlite.close());
    seedCardUser(sqlite);
    const insertCategory = sqlite.prepare(
      "INSERT INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, ?, 'expense', 1)",
    );
    const rows = Array.from({ length: 101 }, (_, i) => {
      const categoryId = `import-category-${i}`;
      insertCategory.run(categoryId, USER_ID, `Category ${i}`);
      return { type: 'expense', amount: 12.34, occurredAt: '2026-10-21', title: `Purchase ${i}`, categoryId };
    });

    const input = importTransactionsInput.parse({ source: { type: 'product', id: 'product-1' }, rows, dryRun });
    const result = await importTransactions(createDb(d1), USER_ID, 'en', input);
    assert.equal(result.created, dryRun ? 0 : 101);
    assert.equal(result.skipped, 0);
    assert.deepEqual(
      result.rows.map((row) => row.categoryId),
      rows.map((row) => row.categoryId),
    );
    assert.equal(result.rows[100]?.categoryName, 'Category 100');
    assert.equal(
      sqlite.prepare('SELECT count(*) AS n FROM "transaction" WHERE user_id = ? AND amount_cents = 1234').get(USER_ID)
        ?.n,
      dryRun ? 0 : 101,
    );
  });
}

test("another user's external id is not mine: the row is imported", async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  sqlite.exec(`
    insert into user (id, name, email, email_verified, created_at, updated_at)
    values ('${USER_B}', 'Bob', 'bob@example.com', 1, 1, 1);
    insert into user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at)
    values ('${USER_B}', 'CO', 'en', 'America/Bogota', 'COP', 1);
    insert into cash_wallet (id, user_id, name, currency, created_at)
    values ('wallet-b', '${USER_B}', 'Cash', 'COP', 1);
  `);
  const db = createDb(d1);
  const theirs = await importTransactions(db, USER_B, 'en', {
    source: { type: 'cash_wallet', id: 'wallet-b' },
    rows: [statementRow({ externalId: 'ref-1' })],
    dryRun: false,
  });
  assert.equal(theirs.created, 1);

  const mine = await importTransactions(db, USER_ID, 'en', command([statementRow({ externalId: 'ref-1' })], false));

  assert.equal(mine.created, 1);
  assert.equal(mine.rows[0]?.duplicate, false);
  assert.deepEqual(storedExternalIds(sqlite), ['ref-1']);
  assert.deepEqual(storedExternalIds(sqlite, USER_B), ['ref-1']);
});

test('an import creates uncounted movements and duplicate detection ignores the mark', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  const db = createDb(d1);

  await importTransactions(db, USER_ID, 'en', command([statementRow()], false));
  const first = sqlite.prepare('SELECT excluded FROM "transaction" WHERE title = ?').get('Exito') as {
    excluded: number;
  };
  assert.equal(first.excluded, 0);

  sqlite.prepare('UPDATE "transaction" SET excluded = 1 WHERE title = ?').run('Exito');
  const second = await importTransactions(db, USER_ID, 'en', command([statementRow()], false));

  assert.deepEqual({ created: second.created, skipped: second.skipped }, { created: 0, skipped: 1 });
  assert.equal(second.rows[0]?.duplicate, true);
});

test('the CSV route imports rows without an external id exactly as before', async (t) => {
  const { sqlite, request, signUp } = createTestApp();
  t.after(() => sqlite.close());
  const { userId, cookie } = await signUp();
  const onboarded = await request('/api/onboarding', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({
      country: 'co',
      locale: 'en',
      timezone: BOGOTA,
      primaryCurrency: 'COP',
      currencies: [],
    }),
  });
  assert.equal(onboarded.status, 201);
  const wallet = sqlite.prepare('SELECT id FROM cash_wallet WHERE user_id = ?').get(userId) as { id: string };
  const post = (rows: object[]) =>
    request('/api/transactions/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ source: { type: 'cash_wallet', id: wallet.id }, rows, dryRun: false }),
    });

  const first = await post([{ type: 'expense', amount: 12.34, occurredAt: '2026-10-21', title: 'Exito' }]);
  assert.equal(first.status, 200);
  assert.deepEqual({ created: ((await first.json()) as { created: number }).created }, { created: 1 });

  // Same row, plus the bank's id this route does not take: ignored, so the fingerprint decides.
  const second = await post([
    { type: 'expense', amount: 12.34, occurredAt: '2026-10-21', title: 'Exito', externalId: 'ref-1' },
  ]);
  const body = (await second.json()) as {
    created: number;
    skipped: number;
    rows: Array<{ duplicate: boolean; possibleDuplicate: boolean; categoryName: string }>;
  };
  assert.equal(second.status, 200);
  assert.deepEqual({ created: body.created, skipped: body.skipped }, { created: 0, skipped: 1 });
  assert.deepEqual(
    body.rows.map((row) => [row.duplicate, row.possibleDuplicate]),
    [[true, false]],
  );
  assert.equal(body.rows[0]?.categoryName, 'Other expenses');
  assert.deepEqual(storedExternalIds(sqlite, userId), [null]);
});

test('the MCP import tool imports rows without an external id exactly as before', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  const db = createDb(d1);
  const importTool = transactionTools[1];
  assert.equal(importTool.name, 'import_transactions');
  // The handler reads only these; the rest of the MCP context belongs to the protocol.
  const context = {
    context: {
      db,
      userId: USER_ID,
      locale: 'en' as const,
      push: null,
      documents: { put: async () => null, get: async () => null, delete: async () => {} },
    } as unknown as McpContext,
    emitCustomEvent: () => {},
  };
  const args = {
    source: { type: 'product' as const, id: 'product-1' },
    rows: [{ type: 'expense' as const, amount: 45.5, occurredAt: '2026-10-21', title: 'Exito' }],
    dryRun: false,
  };

  const first = (await importTool.execute!(args, context)) as { created: number; skipped: number };
  assert.deepEqual({ created: first.created, skipped: first.skipped }, { created: 1, skipped: 0 });

  // The tool takes no external id either: the second call is the fingerprint duplicate it always was.
  const second = (await importTool.execute!(args, context)) as {
    created: number;
    skipped: number;
    rows: Array<{ duplicate: boolean }>;
  };
  assert.deepEqual({ created: second.created, skipped: second.skipped }, { created: 0, skipped: 1 });
  assert.equal(second.rows[0]?.duplicate, true);
  assert.deepEqual(storedExternalIds(sqlite), [null]);
});
