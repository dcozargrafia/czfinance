import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getForecast } = await import('./get-forecast.ts');
const { spendingTools } = await import('./spending.tools.ts');

afterEach(() => mock.timers.reset());

// Bogota is five hours behind UTC, so 15:00Z is the morning of the same day.
const at = (iso: string) => Date.parse(iso);
const morningOf = (day: string) => mock.timers.enable({ apis: ['Date'], now: new Date(`${day}T15:00:00Z`) });

/** 10,000 COP held since long ago, on `today`. */
function openAt(today: string) {
  morningOf(today);
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  addMovement(sqlite, { type: 'income', cents: 1_000_000, on: '2025-01-02T12:00:00Z' });
  return { sqlite, db: createDb(d1) };
}

function addMovement(
  sqlite: DatabaseSync,
  movement: {
    type: 'income' | 'expense';
    cents: number;
    on: string;
    card?: boolean;
    excluded?: boolean;
    bill?: string;
  },
) {
  sqlite
    .prepare(
      "INSERT INTO `transaction` (id, user_id, type, amount_cents, currency, product_id, card_id, category_id, recurring_expense_id, excluded, occurred_at, created_at) VALUES (?, 'user-1', ?, ?, 'COP', ?, ?, 'category-1', ?, ?, ?, 1)",
    )
    .run(
      crypto.randomUUID(),
      movement.type,
      movement.cents,
      movement.card ? null : 'product-1',
      movement.card ? 'card-1' : null,
      movement.bill ?? null,
      movement.excluded ? 1 : 0,
      at(movement.on),
    );
}

const addBill = (sqlite: DatabaseSync, startsOn: string, nextDueOn: string) =>
  sqlite.exec(`
    INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at)
    VALUES ('rent', 'user-1', 'Rent', 300000, 'COP', 'product-1', 'category-1', 'monthly', '${startsOn}', '${nextDueOn}', 1, 1);
  `);

const addTransfer = (
  sqlite: DatabaseSync,
  to: 'savings' | 'card',
  cents: number,
  sent: string,
  received: string | null,
) =>
  sqlite
    .prepare(
      "INSERT INTO transfer (id, user_id, from_product_id, to_product_id, to_card_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, received_at, created_at) VALUES (?, 'user-1', 'product-1', ?, ?, ?, 'COP', ?, 'COP', ?, ?, 1)",
    )
    .run(
      crypto.randomUUID(),
      to === 'savings' ? 'savings-1' : null,
      to === 'card' ? 'card-1' : null,
      cents,
      cents,
      at(sent),
      received && at(received),
    );

/** The days the line changes, with what it changes by: what a reader sees moving. */
function movesOf({ history, days }: Awaited<ReturnType<typeof getForecast>>) {
  let before = history.at(-1)!.balance;
  return days.flatMap(({ day, balance }) => {
    const moved = balance - before;
    before = balance;
    return moved === 0 ? [] : [[day, moved]];
  });
}

test('the forecast covers today and the next 30 days, whatever the day', async () => {
  const windows = [
    ['2026-10-01', '2026-10-31'],
    ['2026-10-15', '2026-11-14'],
    ['2026-11-30', '2026-12-30'],
    ['2026-12-31', '2027-01-30'],
    ['2027-01-30', '2027-03-01'],
    ['2027-02-01', '2027-03-03'],
    ['2027-02-28', '2027-03-30'],
    ['2028-02-29', '2028-03-30'],
  ] as const;
  for (const [today, end] of windows) {
    const { db } = openAt(today);
    const result = await getForecast(db, USER_ID);
    assert.equal(result.periodEnd, end);
    assert.equal(result.days.length, 31);
    assert.deepEqual([result.days[0]!.day, result.days.at(-1)!.day], [today, end]);
    // The days lived still start with the month.
    assert.equal(result.history[0]!.day, `${today.slice(0, 7)}-01`);
    mock.timers.reset();
  }
});

test('the window follows the day of the user, not the one of the server', async () => {
  const { db } = openAt('2026-10-31');
  // 03:00Z on the 1st is still the evening of the 31st in Bogota.
  mock.timers.setTime(at('2026-11-01T03:00:00Z'));
  const result = await getForecast(db, USER_ID);
  assert.deepEqual([result.day, result.periodEnd], ['2026-10-31', '2026-11-30']);
});

test('two due dates of a monthly bill can fall in the window, each on its day', async () => {
  const { sqlite, db } = openAt('2027-01-30');
  addBill(sqlite, '2026-12-31', '2027-01-31');
  assert.deepEqual(movesOf(await getForecast(db, USER_ID)), [
    ['2027-01-31', -3_000],
    ['2027-02-28', -3_000],
  ]);
});

test('a movement dated ahead counts once, on its day, excluded or not', async () => {
  const { sqlite, db } = openAt('2026-12-30');
  addMovement(sqlite, { type: 'expense', cents: 50_000, on: '2026-12-31T17:00:00Z' });
  addMovement(sqlite, { type: 'income', cents: 90_000, on: '2027-01-05T17:00:00Z' });
  addMovement(sqlite, { type: 'expense', cents: 20_000, on: '2027-01-10T17:00:00Z', excluded: true });
  // Late on the last day in Bogota, already the 30th in UTC; the next one is outside.
  addMovement(sqlite, { type: 'expense', cents: 10_000, on: '2027-01-30T04:59:59Z' });
  addMovement(sqlite, { type: 'expense', cents: 70_000, on: '2027-01-30T05:00:00Z' });
  // A purchase with a credit card leaves the accounts with its statement (D16).
  addMovement(sqlite, { type: 'expense', cents: 80_000, on: '2027-01-02T17:00:00Z', card: true });

  const result = await getForecast(db, USER_ID);

  assert.equal(result.history.at(-1)!.balance, 10_000);
  assert.deepEqual(movesOf(result), [
    ['2026-12-31', -500],
    ['2027-01-05', 900],
    ['2027-01-10', -200],
    ['2027-01-29', -100],
  ]);
});

test('a bill already paid with a date ahead is not asked for again', async () => {
  const { sqlite, db } = openAt('2026-12-30');
  // Due on the 2nd and confirmed for that day: the schedule is on February's.
  addBill(sqlite, '2026-11-02', '2027-02-02');
  addMovement(sqlite, { type: 'expense', cents: 310_000, on: '2027-01-02T17:00:00Z', bill: 'rent' });
  assert.deepEqual(movesOf(await getForecast(db, USER_ID)), [['2027-01-02', -3_100]]);
});

test("a transfer between the user's accounts leaves and arrives on its own days", async () => {
  const { sqlite, db } = openAt('2026-12-30');
  sqlite.exec(
    "INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES ('savings-1', 'user-1', 'account-1', 'savings', 'Savings', 'COP', 1)",
  );
  addTransfer(sqlite, 'savings', 100_000, '2027-01-04T17:00:00Z', '2027-01-04T17:00:00Z');
  addTransfer(sqlite, 'savings', 20_000, '2027-01-05T17:00:00Z', '2027-01-07T17:00:00Z');
  // On its way since yesterday, with no arrival: nobody knows when it comes.
  addTransfer(sqlite, 'savings', 30_000, '2026-12-29T17:00:00Z', null);

  const result = await getForecast(db, USER_ID);

  assert.equal(result.history.at(-1)!.balance, 9_700);
  assert.deepEqual(movesOf(result), [
    ['2027-01-05', -200],
    ['2027-01-07', 200],
  ]);
});

/** A statement that asks for 4,000 on the 5th of January, cut on the 20th of each month. */
function openWithStatement(today = '2026-12-30') {
  const opened = openAt(today);
  opened.sqlite.exec(`
    UPDATE card SET statement_day = 20, due_day = 5 WHERE id = 'card-1';
    INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at)
    VALUES ('statement', 'user-1', 'card-1', '2026-12-20', '2027-01-05', 400000, 1);
  `);
  return opened;
}

test('a card payment dated ahead takes its part of the statement, so it leaves once', async () => {
  const { sqlite, db } = openWithStatement();
  // One already arrived, which the statement knows, and one for the 3rd.
  addTransfer(sqlite, 'card', 100_000, '2026-12-28T17:00:00Z', '2026-12-28T17:00:00Z');
  addTransfer(sqlite, 'card', 150_000, '2027-01-03T17:00:00Z', '2027-01-03T17:00:00Z');
  assert.deepEqual(movesOf(await getForecast(db, USER_ID)), [
    ['2027-01-03', -1_500],
    ['2027-01-05', -1_500],
  ]);
});

test('a card payment larger than the statement leaves whole, and the statement never gives money back', async () => {
  const { sqlite, db } = openWithStatement();
  addTransfer(sqlite, 'card', 600_000, '2027-01-03T17:00:00Z', '2027-01-03T17:00:00Z');
  assert.deepEqual(movesOf(await getForecast(db, USER_ID)), [['2027-01-03', -6_000]]);
});

test('a card payment after the due date pays it late, and one after the next cut pays the next statement', async () => {
  const late = openWithStatement();
  addTransfer(late.sqlite, 'card', 400_000, '2027-01-08T17:00:00Z', '2027-01-08T17:00:00Z');
  assert.deepEqual(movesOf(await getForecast(late.db, USER_ID)), [['2027-01-08', -4_000]]);
  mock.timers.reset();

  const next = openWithStatement();
  addTransfer(next.sqlite, 'card', 400_000, '2027-01-21T17:00:00Z', '2027-01-21T17:00:00Z');
  assert.deepEqual(movesOf(await getForecast(next.db, USER_ID)), [
    ['2027-01-05', -4_000],
    ['2027-01-21', -4_000],
  ]);
});

test('a card payment on its way already left the accounts, so the statement does not take it again', async () => {
  const { sqlite, db } = openWithStatement();
  addTransfer(sqlite, 'card', 400_000, '2026-12-29T17:00:00Z', null);
  const result = await getForecast(db, USER_ID);
  assert.equal(result.history.at(-1)!.balance, 6_000);
  assert.deepEqual(movesOf(result), []);
});

test('the web and the assistant read the same forecast', async () => {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  const { seedDemo } = await import('../demo/seed-demo.ts');
  await seedDemo(app.db, userId, 'en');

  const response = await app.request('/api/spending/forecast', { headers: { cookie } });
  const tool = spendingTools.find(({ name }) => name === 'forecast')!;
  const fromTool = await tool.execute!({}, { context: { db: app.db, userId } } as never);

  assert.equal(response.status, 200);
  assert.deepEqual(fromTool, await response.json());
});
