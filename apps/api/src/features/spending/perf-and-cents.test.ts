import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedCardUser, TIMEZONE, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { startOfDayIn } = await import('../../shared/day-range.ts');
const { fromCents } = await import('../../shared/money.ts');
const { adjustmentsFrom, assetsAndLiabilities, computeBalancesAt } = await import('../balances/compute-balances.ts');
const { getLedger } = await import('../balances/get-balances.ts');
const { shiftDay } = await import('../calendar/calendar-days.ts');
const { getForecast } = await import('./get-forecast.ts');

test('getForecast computes single-pass daily history matching per-day computeBalancesAt across 5,000 movements', async () => {
  const now = new Date('2026-03-25T15:00:00Z');
  mock.timers.enable({ apis: ['Date'], now });
  try {
    const { sqlite, d1 } = openTestDb();
    seedCardUser(sqlite);
    sqlite.exec(`
      insert into category (id, user_id, name, kind, created_at)
      values ('cat-inc', 'user-1', 'Salary', 'income', 1);
    `);

    // Seed 5,000 movements spread across January–March 2026.
    const insert = sqlite.prepare(`
      insert into "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, occurred_at)
      values (?, 'user-1', ?, ?, 'COP', 'product-1', ?, ?)
    `);
    const baseMs = Date.UTC(2026, 0, 1, 12, 0, 0);
    const spanMs = now.getTime() - baseMs;
    sqlite.exec('begin');
    for (let i = 0; i < 5000; i++) {
      const isIncome = i % 10 === 0;
      const at = baseMs + Math.floor((spanMs * i) / 5000);
      insert.run(
        `tx-${i}`,
        isIncome ? 'income' : 'expense',
        isIncome ? 10000 : 500,
        isIncome ? 'cat-inc' : 'category-1',
        at,
      );
    }
    sqlite.exec('commit');

    const db = createDb(d1);
    const forecast = await getForecast(db, USER_ID);
    const ledger = await getLedger(db, USER_ID);
    const monthStart = '2026-03-01';
    const today = '2026-03-25';
    const monthStartAt = startOfDayIn(TIMEZONE, monthStart);
    const historyLedger = adjustmentsFrom(
      { ...ledger, adjustments: ledger.adjustments.filter((a) => a.adjustedAt <= now) },
      monthStartAt,
    );
    const assetsOf = (b: ReturnType<typeof computeBalancesAt>) =>
      assetsAndLiabilities(b).find((t) => t.currency === 'COP')?.assetsCents ?? 0;

    const expected: Array<{ day: string; balance: number }> = [];
    for (let day = monthStart; day < today; day = shiftDay(day, 1)) {
      const at = new Date(startOfDayIn(TIMEZONE, shiftDay(day, 1)).getTime() - 1);
      expected.push({ day, balance: fromCents(assetsOf(computeBalancesAt({ ...historyLedger, at }))) });
    }
    expected.push({ day: today, balance: fromCents(assetsOf(computeBalancesAt({ ...ledger, at: now }))) });

    assert.deepEqual(forecast.history, expected);
  } finally {
    mock.timers.reset();
  }
});
