import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { createRecurringExpense, createRecurringExpenseInput } = await import('./create-recurring-expense.ts');
const { dismissSubscriptionSuggestion, dismissSubscriptionSuggestionInput } =
  await import('./dismiss-subscription-suggestion.ts');
const { listSubscriptionSuggestions } = await import('./list-subscription-suggestions.ts');

const NOW = new Date('2026-12-18T12:00:00.000Z');
const SUGGESTION_KEY = 'expense|name|netflix|COP|monthly';

type Sqlite = ReturnType<typeof openTestDb>['sqlite'];

const addCharge = (
  sqlite: Sqlite,
  id: string,
  occurredAt: string,
  over: {
    userId?: string;
    description?: string;
    cents?: number;
    excluded?: number;
    recurring?: string;
    cardId?: string | null;
  } = {},
) =>
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, card_id, category_id, title, description, occurred_at, excluded, recurring_expense_id)
       VALUES (?, ?, 'expense', ?, 'COP', ?, 'category-1', 'RECIBO', ?, ?, ?, ?)`,
    )
    .run(
      id,
      over.userId ?? USER_ID,
      over.cents ?? 50_000,
      over.cardId === undefined ? 'card-1' : over.cardId,
      over.description ?? 'Netflix',
      Date.parse(occurredAt),
      over.excluded ?? 0,
      over.recurring ?? null,
    );

const seedMonthly = (sqlite: Sqlite) => {
  seedCardUser(sqlite);
  addCharge(sqlite, 'tx-1', '2026-09-03T15:00:00.000Z');
  addCharge(sqlite, 'tx-2', '2026-10-03T15:00:00.000Z');
  addCharge(sqlite, 'tx-3', '2026-11-03T15:00:00.000Z');
};

const newRecurring = {
  name: 'Netflix',
  amount: 500,
  source: { type: 'card' as const, id: 'card-1' },
  categoryId: 'category-1',
  frequency: 'monthly' as const,
  startsOn: '2027-01-03',
};

test('a monthly unlinked charge shows exactly one suggestion (Done when)', async () => {
  const { sqlite, d1 } = openTestDb();
  seedMonthly(sqlite);
  const db = createDb(d1);

  const suggestions = await listSubscriptionSuggestions(db, USER_ID, NOW);

  assert.equal(suggestions.length, 1);
  assert.deepEqual(suggestions[0], {
    key: SUGGESTION_KEY,
    name: 'Netflix',
    frequency: 'monthly',
    amountCents: 50_000,
    amount: 500,
    currency: 'COP',
    source: { type: 'card', id: 'card-1' },
    categoryId: 'category-1',
    counterpartyId: null,
    lastChargeOn: '2026-11-03',
    startsOn: '2027-01-03',
    chargeCount: 3,
    movementIds: ['tx-1', 'tx-2', 'tx-3'],
  });
});

test('converting links the past movements and the suggestion stops showing', async () => {
  const { sqlite, d1 } = openTestDb();
  seedMonthly(sqlite);
  const db = createDb(d1);

  const created = await createRecurringExpense(db, USER_ID, {
    ...newRecurring,
    linkMovements: ['tx-1', 'tx-2', 'tx-3'],
  });

  assert.equal(created.linkedMovements, 3);
  const linked = sqlite
    .prepare('SELECT id, recurring_expense_id FROM "transaction" WHERE recurring_expense_id = ? ORDER BY id')
    .all(created.id) as { id: string; recurring_expense_id: string }[];
  assert.deepEqual(
    linked.map((row) => row.id),
    ['tx-1', 'tx-2', 'tx-3'],
  );
  assert.deepEqual(await listSubscriptionSuggestions(db, USER_ID, NOW), []);
});

test('a movement of another user is ignored and the creation still succeeds', async () => {
  const { sqlite, d1 } = openTestDb();
  seedMonthly(sqlite);
  sqlite.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
    VALUES ('user-2', 'Beto', 'beto@example.com', 1, 1, 1);
    INSERT INTO bank (id, user_id, name, created_at) VALUES ('bank-2', 'user-2', 'Their bank', 1);
    INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES ('account-2', 'user-2', 'bank-2', 'Theirs', 1);
    INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at)
    VALUES ('product-2', 'user-2', 'account-2', 'checking', 'Theirs', 'COP', 1);
    INSERT INTO category (id, user_id, name, kind, created_at) VALUES ('category-2', 'user-2', 'Food', 'expense', 1);
    INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at, excluded)
    VALUES ('theirs', 'user-2', 'expense', 50000, 'COP', 'product-2', 'category-2', 'RECIBO', 1, 0);
  `);
  const db = createDb(d1);

  const created = await createRecurringExpense(db, USER_ID, {
    ...newRecurring,
    linkMovements: ['tx-1', 'theirs', 'tx-2'],
  });

  assert.equal(created.linkedMovements, 2);
  const theirs = sqlite.prepare('SELECT recurring_expense_id FROM "transaction" WHERE id = \'theirs\'').get() as {
    recurring_expense_id: string | null;
  };
  assert.equal(theirs.recurring_expense_id, null);
});

test('an id already linked to another recurring expense is left alone', async () => {
  const { sqlite, d1 } = openTestDb();
  seedMonthly(sqlite);
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on)
    VALUES ('other-expense', 'user-1', 'Other', 50000, 'COP', 'card-1', 'category-1', 'monthly', '2026-08-03', '2026-08-03');
  `);
  addCharge(sqlite, 'tx-0', '2026-08-03T15:00:00.000Z', { recurring: 'other-expense' });
  const db = createDb(d1);

  const created = await createRecurringExpense(db, USER_ID, {
    ...newRecurring,
    linkMovements: ['tx-0', 'tx-1'],
  });

  assert.equal(created.linkedMovements, 1);
  const row = sqlite.prepare(`SELECT recurring_expense_id FROM "transaction" WHERE id = 'tx-0'`).get() as {
    recurring_expense_id: string;
  };
  assert.equal(row.recurring_expense_id, 'other-expense');
});

test('dismissing a suggestion keeps it away, only for the user who dismissed it', async () => {
  const { sqlite, d1 } = openTestDb();
  seedMonthly(sqlite);
  sqlite.exec(`
    INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
    VALUES ('user-2', 'Beto', 'beto@example.com', 1, 1, 1);
  `);
  const db = createDb(d1);

  // Another user dismissing the same key does not hide user-1's suggestion.
  await dismissSubscriptionSuggestion(db, 'user-2', { key: SUGGESTION_KEY });
  assert.equal((await listSubscriptionSuggestions(db, USER_ID, NOW)).length, 1);

  await dismissSubscriptionSuggestion(db, USER_ID, { key: SUGGESTION_KEY });
  // Dismissing twice is harmless (on conflict do nothing).
  await dismissSubscriptionSuggestion(db, USER_ID, { key: SUGGESTION_KEY });
  assert.deepEqual(await listSubscriptionSuggestions(db, USER_ID, NOW), []);
});

test('the dismissed key is bounded', () => {
  assert.equal(dismissSubscriptionSuggestionInput.safeParse({ key: 'x'.repeat(300) }).success, true);
  assert.equal(dismissSubscriptionSuggestionInput.safeParse({ key: 'x'.repeat(301) }).success, false);
  assert.equal(dismissSubscriptionSuggestionInput.safeParse({ key: '  ' }).success, false);
});

test('a charge on the same day it is detected starts next period, never today', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  addCharge(sqlite, 'tx-1', '2026-10-18T15:00:00.000Z');
  addCharge(sqlite, 'tx-2', '2026-11-18T15:00:00.000Z');
  addCharge(sqlite, 'tx-3', '2026-12-18T15:00:00.000Z');
  const db = createDb(d1);

  const suggestions = await listSubscriptionSuggestions(db, USER_ID, NOW);

  assert.equal(suggestions[0]?.startsOn, '2027-01-18');
});

test('excluded movements and ones already linked do not form a suggestion', async () => {
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  addCharge(sqlite, 'tx-1', '2026-10-03T15:00:00.000Z', { excluded: 1 });
  addCharge(sqlite, 'tx-2', '2026-11-03T15:00:00.000Z', { excluded: 1 });
  addCharge(sqlite, 'tx-3', '2026-12-03T15:00:00.000Z', { excluded: 1 });
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on)
    VALUES ('exp-1', 'user-1', 'Spotify', 50000, 'COP', 'card-1', 'category-1', 'monthly', '2026-10-04', '2026-10-04');
  `);
  addCharge(sqlite, 'tx-4', '2026-10-04T15:00:00.000Z', { description: 'Spotify', recurring: 'exp-1' });
  addCharge(sqlite, 'tx-5', '2026-11-04T15:00:00.000Z', { description: 'Spotify', recurring: 'exp-1' });
  addCharge(sqlite, 'tx-6', '2026-12-04T15:00:00.000Z', { description: 'Spotify', recurring: 'exp-1' });
  const db = createDb(d1);

  assert.deepEqual(await listSubscriptionSuggestions(db, USER_ID, NOW), []);
});

test('duplicate ids in linkMovements count once and an income movement is never linked', async () => {
  const { sqlite, d1 } = openTestDb();
  seedMonthly(sqlite);
  addCharge(sqlite, 'income-1', '2026-11-03T15:00:00.000Z');
  sqlite.prepare("UPDATE \"transaction\" SET type = 'income' WHERE id = 'income-1'").run();
  const db = createDb(d1);

  const created = await createRecurringExpense(db, USER_ID, {
    ...newRecurring,
    linkMovements: ['tx-1', 'tx-1', 'tx-2', 'income-1'],
  });

  assert.equal(created.linkedMovements, 2);
  const income = sqlite.prepare('SELECT recurring_expense_id FROM "transaction" WHERE id = \'income-1\'').get() as {
    recurring_expense_id: string | null;
  };
  assert.equal(income.recurring_expense_id, null);
});

test('linkMovements takes at most 200 ids of bounded length', () => {
  const ok = { ...newRecurring, linkMovements: Array.from({ length: 200 }, (_, i) => `id-${i}`) };
  assert.equal(createRecurringExpenseInput.safeParse(ok).success, true);
  assert.equal(
    createRecurringExpenseInput.safeParse({ ...ok, linkMovements: [...ok.linkMovements, 'x'] }).success,
    false,
  );
  assert.equal(createRecurringExpenseInput.safeParse({ ...newRecurring, linkMovements: [''] }).success, false);
  assert.equal(
    createRecurringExpenseInput.safeParse({ ...newRecurring, linkMovements: ['x'.repeat(101)] }).success,
    false,
  );
});

test('renaming the charges changes no suggestion: the statement text keys them (issue #131)', async () => {
  const suggestionsWith = async (renamed: boolean) => {
    const { sqlite, d1 } = openTestDb();
    seedCardUser(sqlite);
    for (const [id, at] of [
      ['tx-1', '2026-09-03T15:00:00.000Z'],
      ['tx-2', '2026-10-03T15:00:00.000Z'],
      ['tx-3', '2026-11-03T15:00:00.000Z'],
    ] as const)
      sqlite
        .prepare(
          `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, card_id, category_id, title, statement_title, occurred_at)
           VALUES (?, ?, 'expense', 50000, 'COP', 'card-1', 'category-1', ?, ?, ?)`,
        )
        .run(id, USER_ID, renamed ? 'Netflix' : `RECIBO NETFLIX ${id}`, `RECIBO NETFLIX ${id}`, Date.parse(at));
    return listSubscriptionSuggestions(createDb(d1), USER_ID, NOW);
  };

  const plain = await suggestionsWith(false);
  assert.equal(plain.length, 1);
  assert.equal(plain[0]!.key, 'expense|concept|recibo netflix tx-|COP|monthly');
  assert.deepEqual(await suggestionsWith(true), plain);
});

test('contacts stored on charges and recurring expenses change no suggestion, exclusion or dismissal (#130)', async () => {
  /** What the ledger suggests, with or without the contacts that rows written before #130 still point at. */
  const suggested = async (withContacts: boolean) => {
    const { sqlite, d1 } = openTestDb();
    seedCardUser(sqlite);
    const names = ['Netflix', 'Spotify', 'Gym', 'Cloud'];
    for (const name of names) {
      for (const month of ['09', '10', '11']) {
        addCharge(sqlite, `${name}-${month}`, `2026-${month}-03T15:00:00.000Z`, { description: name });
      }
    }
    // Gym is tracked under its own name. Cloud is tracked under another one: only the name excludes.
    sqlite.exec(`
      INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, card_id, category_id, frequency, starts_on, next_due_on)
      VALUES ('r-gym', 'user-1', 'GYM', 50000, 'COP', 'card-1', 'category-1', 'monthly', '2026-12-03', '2026-12-03'),
             ('r-cloud', 'user-1', 'Backups', 50000, 'COP', 'card-1', 'category-1', 'monthly', '2026-12-03', '2026-12-03');
    `);
    if (withContacts) {
      for (const name of names) {
        sqlite.exec(`
          INSERT INTO counterparty (id, user_id, name, kind, created_at) VALUES ('c-${name}', 'user-1', '${name}', 'business', 1);
          UPDATE "transaction" SET counterparty_id = 'c-${name}' WHERE description = '${name}';
        `);
      }
      sqlite.exec(`
        UPDATE recurring_expense SET counterparty_id = 'c-Gym' WHERE id = 'r-gym';
        UPDATE recurring_expense SET counterparty_id = 'c-Cloud' WHERE id = 'r-cloud';
      `);
    }
    const db = createDb(d1);
    await dismissSubscriptionSuggestion(db, USER_ID, { key: 'expense|name|spotify|COP|monthly' });
    return (await listSubscriptionSuggestions(db, USER_ID, NOW)).map(
      ({ key, name, amount, startsOn, movementIds }) => ({
        key,
        name,
        amount,
        startsOn,
        movementIds,
      }),
    );
  };

  const plain = await suggested(false);
  assert.deepEqual(
    plain.map((suggestion) => suggestion.name),
    ['Cloud', 'Netflix'],
  );
  assert.deepEqual(await suggested(true), plain);
});
