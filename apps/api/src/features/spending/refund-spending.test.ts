// A refund lowers its category's spending wherever spending is read (#253, design D3). Every screen has
// its own query, so this file holds them all to the same figure over the same movements.
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { mock, test, type TestContext } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { getBalances } = await import('../balances/get-balances.ts');
const { listBudgets } = await import('../budgets/list-budgets.ts');
const { getCalendar } = await import('../calendar/get-calendar.ts');
const { categorySpending } = await import('./category-spending.ts');
const { categoryExpenses, getCategorySpending, monthExpenseRows } = await import('./get-category-spending.ts');
const { getForecast } = await import('./get-forecast.ts');
const { getSpendingHistory } = await import('./get-spending-history.ts');
const { summarizeMonth } = await import('./monthly-summary.ts');
const { spendingTools } = await import('./spending.tools.ts');
const { listTransactionsPage, listTransactionsPageInput } = await import('../transactions/list-transactions.ts');
const { summarizeTransactions } = await import('../transactions/summarize-transactions.ts');
const { transactionTools } = await import('../transactions/transactions.tools.ts');

type Movement = {
  id: string;
  cents: number;
  at: string;
  refund?: boolean;
  income?: boolean;
  category?: string;
  card?: boolean;
  currency?: string;
  primaryCents?: number;
  months?: number;
  excluded?: boolean;
};

const insert = (sqlite: DatabaseSync, rows: Movement[]) => {
  const statement = sqlite.prepare(`
    INSERT INTO "transaction" (id, user_id, type, refund, amount_cents, currency, primary_amount_cents, card_id, product_id, category_id, installment_months, excluded, occurred_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`);
  for (const row of rows)
    statement.run(
      row.id,
      USER_ID,
      row.refund || row.income ? 'income' : 'expense',
      row.refund ? 1 : 0,
      row.cents,
      row.currency ?? 'COP',
      row.primaryCents ?? null,
      row.card ? 'card-1' : null,
      row.card ? null : 'product-1',
      row.category ?? 'category-1',
      row.months ?? null,
      row.excluded ? 1 : 0,
      Date.parse(row.at),
    );
};

/** Mid-December 2026 in Bogota: a budget on Food, a second expense category and an income one. */
function december(t: TestContext, rows: Movement[]) {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-15T15:00:00Z') });
  const { sqlite, d1 } = openTestDb();
  t.after(() => {
    mock.timers.reset();
    sqlite.close();
  });
  seedCardUser(sqlite);
  sqlite.exec(`
    INSERT INTO category (id, user_id, name, kind, created_at)
      VALUES ('clothes', 'user-1', 'Clothes', 'expense', 1), ('salary', 'user-1', 'Salary', 'income', 1);
    INSERT INTO budget (id, user_id, category_id, amount_cents, currency, created_at)
      VALUES ('budget-food', 'user-1', 'category-1', 100000, 'COP', 1), ('budget-clothes', 'user-1', 'clothes', 50000, 'COP', 1);
  `);
  insert(sqlite, rows);
  return { sqlite, db: createDb(d1) };
}

type Db = ReturnType<typeof december>['db'];

const DAYS = { from: '2026-12-01', to: '2027-01-01' };
// The movement filter reads UTC days; no row here is near midnight.
const MONTH = { from: '2026-12-01', to: '2026-12-31' };

const callTool = async (db: Db, name: string, input: object) => {
  const tool = [...spendingTools, ...transactionTools].find((candidate) => candidate.name === name);
  assert.ok(tool?.execute, name);
  return (await tool.execute(input as never, { context: { db, userId: USER_ID, locale: 'en' } } as never)) as never;
};

/** What December spent according to every screen that weighs a spread purchase by its share of the month. */
async function byShare(db: Db) {
  const overview = await getCategorySpending(db, USER_ID, 'en', { month: '2026-12' });
  const spending = await getSpendingHistory(db, USER_ID, 'en', { months: 6 });
  const summary = summarizeMonth(
    categorySpending(
      categoryExpenses(await monthExpenseRows(db, USER_ID, 'America/Bogota', '2026-12'), 'America/Bogota'),
      '2026-12',
      'COP',
    ),
  );
  const agentMonth = await callTool(db, 'spending_by_category', { month: '2026-12' });
  const agentHistory = await callTool(db, 'spending_history', { months: 6 });
  return {
    overview: overview.currencies[0]!.total,
    spending: spending.currencies[0]!.total.amount,
    summary: summary && summary.totalCents / 100,
    agentMonth: (agentMonth as typeof overview).currencies[0]!.total,
    agentHistory: (agentHistory as typeof spending).currencies[0]!.total.amount,
    budgets: (await listBudgets(db, USER_ID)).reduce((sum, budget) => sum + Math.round(budget.spent * 100), 0) / 100,
  };
}

/** What December spent according to the ones that count a spread purchase whole, on the day it was made. */
async function byDay(db: Db) {
  const calendar = await getCalendar(db, USER_ID, 'en', DAYS);
  const totals = await summarizeTransactions(db, USER_ID, 'en', MONTH);
  const agent = (await callTool(db, 'summarize_transactions', MONTH)) as { summary: typeof totals };
  const expenseIn = (rows: typeof totals) =>
    rows.find((total) => total.currency === 'COP' && total.type === 'expense')!.amount;
  return {
    calendar: calendar.days.reduce((sum, day) => sum + Math.round(day.spent * 100), 0) / 100,
    movements: expenseIn(totals),
    agent: expenseIn(agent.summary),
  };
}

const PLAIN: Movement[] = [
  { id: 'groceries', cents: 80_000, at: '2026-12-02T15:00:00Z' },
  { id: 'partly-back', cents: 30_000, at: '2026-12-05T15:00:00Z', refund: true },
  { id: 'coat', cents: 60_000, at: '2026-12-03T15:00:00Z', category: 'clothes', card: true },
  { id: 'coat-back', cents: 60_000, at: '2026-12-09T15:00:00Z', category: 'clothes', card: true, refund: true },
  { id: 'abroad', cents: 1_000, currency: 'USD', primaryCents: 40_000, card: true, at: '2026-12-04T15:00:00Z' },
  {
    id: 'abroad-back',
    cents: 500,
    currency: 'USD',
    primaryCents: 19_000,
    card: true,
    at: '2026-12-08T15:00:00Z',
    refund: true,
  },
  { id: 'kept-out', cents: 99_000, at: '2026-12-08T15:00:00Z', refund: true, excluded: true },
  { id: 'pay', cents: 500_000, at: '2026-12-01T15:00:00Z', income: true, category: 'salary' },
];

test('every screen gives the same spending, with refunds taken away', async (t) => {
  const { db } = december(t, PLAIN);
  // 800 - 300 in food, 600 - 600 in clothes, 400 - 190 abroad.
  const spent = 710;

  assert.deepEqual(await byShare(db), {
    overview: spent,
    spending: spent,
    summary: spent,
    agentMonth: spent,
    agentHistory: spent,
    budgets: spent,
  });
  assert.deepEqual(await byDay(db), { calendar: spent, movements: spent, agent: spent });
});

test('a spread purchase weighs its share, and the refund of it counts whole in the month it arrives', async (t) => {
  const { db } = december(t, [
    ...PLAIN,
    { id: 'sofa', cents: 60_000, at: '2026-11-10T15:00:00Z', card: true, months: 6 },
    { id: 'sofa-discount', cents: 5_000, at: '2026-12-11T15:00:00Z', card: true, refund: true },
  ]);
  const figures = await byShare(db);
  // 710, plus 100 of the sofa, minus the 50 that came back.
  assert.deepEqual([...new Set(Object.values(figures))], [760]);
});

test('a refund is income nowhere', async (t) => {
  const { db } = december(t, PLAIN);
  const calendar = await getCalendar(db, USER_ID, 'en', DAYS);
  assert.equal(
    calendar.days.reduce((sum, day) => sum + day.received, 0),
    5_000,
  );
  const totals = await summarizeTransactions(db, USER_ID, 'en', MONTH);
  assert.equal(totals.find((total) => total.type === 'income')!.amount, 5_000);
});

test('a month with more back than spent is negative everywhere, and sends no summary', async (t) => {
  const { db } = december(t, [
    { id: 'coat', cents: 60_000, at: '2026-11-20T15:00:00Z', category: 'clothes' },
    { id: 'coat-back', cents: 60_000, at: '2026-12-04T15:00:00Z', category: 'clothes', refund: true },
    { id: 'bread', cents: 1_000, at: '2026-12-05T15:00:00Z' },
  ]);

  assert.deepEqual(await byShare(db), {
    overview: -590,
    spending: -590,
    summary: null,
    agentMonth: -590,
    agentHistory: -590,
    budgets: -590,
  });
  assert.deepEqual(await byDay(db), { calendar: -590, movements: -590, agent: -590 });
  // The purchase stays in the month it was made.
  const november = await getCategorySpending(db, USER_ID, 'en', { month: '2026-11' });
  assert.equal(november.currencies[0]!.total, 600);
  const clothes = (await listBudgets(db, USER_ID)).find((budget) => budget.categoryId === 'clothes');
  assert.equal(clothes!.spent, -600);
});

test('the movements a spent month opens include its refunds, and add up to it', async (t) => {
  const { db } = december(t, PLAIN);
  const page = await listTransactionsPage(
    db,
    USER_ID,
    'en',
    listTransactionsPageInput.parse({ spentMonth: '2026-12', spentCurrency: 'COP', type: 'expense', limit: 200 }),
  );
  assert.deepEqual(
    page.items.map((row) => [row.id, row.refund]),
    [
      ['coat-back', true],
      ['abroad-back', true],
      ['partly-back', true],
      ['abroad', false],
      ['coat', false],
      ['groceries', false],
    ],
  );
  const shares = page.items.map((row) => (row.refund ? -1 : 1) * row.monthShare!.amount);
  assert.equal(
    shares.reduce((sum, share) => sum + share, 0),
    710,
  );
});

test('a refund moves balances and card debt as the income it is', async (t) => {
  const { sqlite, db } = december(t, PLAIN);
  const marked = await getBalances(db, USER_ID);
  sqlite.exec('UPDATE "transaction" SET refund = 0');
  assert.deepEqual(await getBalances(db, USER_ID), marked);
});

test('the pace of the forecast ignores refunds; its starting balance holds their money', async (t) => {
  // 70 COP in each of the four weeks before: 10 a day.
  const weeks = ['2026-11-18', '2026-11-25', '2026-12-02', '2026-12-09'].map((day, index) => ({
    id: `week-${index}`,
    cents: 7_000,
    at: `${day}T15:00:00Z`,
  }));
  const { sqlite, db } = december(t, weeks);
  const before = await getForecast(db, USER_ID);
  assert.ok(before.dailyPace);
  insert(sqlite, [{ id: 'back', cents: 6_000, at: '2026-12-10T15:00:00Z', refund: true }]);
  const after = await getForecast(db, USER_ID);

  assert.equal(after.dailyPace, before.dailyPace);
  assert.equal(after.days[0]!.balance - before.days[0]!.balance, 60);
});
