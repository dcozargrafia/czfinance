import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { seedCardUser, TIMEZONE, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { checkDueBills } = await import('./check-due-bills.ts');
const { cardPaymentScan, dueCardPayments } = await import('./due-card-payments.ts');
const { listCardCycles } = await import('../card-statements/list-card-cycles.ts');
const { cardPayments } = await import('../card-statements/card-payments.ts');
const { recordCardStatement } = await import('../card-statements/record-card-statement.ts');

const HOOK = 'https://hook-a.example.com/dqfinance';
const HOOK_B = 'https://hook-b.example.com/dqfinance';
const originalFetch = globalThis.fetch;
afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = originalFetch;
});

// 18 October in Bogota. The card cuts on September 30th and is paid on October 20th, inside three days.
const pinClock = (now = '2026-10-18T15:00:00Z') => mock.timers.enable({ apis: ['Date'], now: new Date(now) });

type Call = { url: string; headers: Record<string, string>; body: unknown };
const stubFetch = (status: (url: string) => number = () => 204) => {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = url.startsWith('https://hook') ? JSON.parse(String(init?.body)) : null;
    calls.push({ url, headers: init?.headers as Record<string, string>, body });
    return new Response(null, { status: status(url) });
  }) as typeof fetch;
  return calls;
};

const setup = (now?: string) => {
  pinClock(now);
  const { sqlite, d1 } = openTestDb();
  seedCardUser(sqlite);
  sqlite.exec(`UPDATE user_settings SET reminder_lead_days = 3`);
  sqlite.exec(`UPDATE card SET statement_day = 30, due_day = 20 WHERE id = 'card-1'`);
  return { sqlite, d1, db: createDb(d1) };
};
const addHook = (sqlite: DatabaseSync, id = 'hook-1', url = HOOK) =>
  sqlite
    .prepare(
      `INSERT INTO webhook (id, user_id, url, secret, active, created_at) VALUES (?, ?, ?, 'shhh-secret-value', 1, 1)`,
    )
    .run(id, USER_ID, url);
const addStatement = (sqlite: DatabaseSync, closedOn: string, dueOn: string, cents: number, cardId = 'card-1') =>
  sqlite
    .prepare(
      `INSERT INTO card_statement (id, user_id, card_id, closed_on, due_on, payment_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, 1)`,
    )
    .run(`${cardId}:${closedOn}`, USER_ID, cardId, closedOn, dueOn, cents);
const addPayment = (sqlite: DatabaseSync, cents: number, at: string, cardId = 'card-1', currency = 'COP') =>
  sqlite
    .prepare(
      `INSERT INTO transfer (id, user_id, from_product_id, to_card_id, sent_amount_cents, sent_currency, received_amount_cents, received_currency, sent_at, received_at, created_at) VALUES (?, ?, 'product-1', ?, ?, 'COP', ?, ?, ?, ?, 1)`,
    )
    .run(crypto.randomUUID(), USER_ID, cardId, cents, cents, currency, Date.parse(at), Date.parse(at));
const notices = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(`SELECT due_on, by_webhook, by_push FROM card_payment_notice ORDER BY due_on`)
    .all()
    .map((row) => [row.due_on, row.by_webhook, row.by_push]);
const cron = () => ({ timezone: TIMEZONE, reminderLeadDays: 3, locale: 'en' as const, push: vapidConfig() });

test('a card payment is announced once by webhook, with its date and what is left (#177)', async () => {
  const { sqlite, db } = setup();
  addHook(sqlite);
  addStatement(sqlite, '2026-09-30', '2026-10-20', 50_000);
  addPayment(sqlite, 20_000, '2026-10-05T15:00:00Z');
  const calls = stubFetch();

  assert.equal((await checkDueBills(db, USER_ID)).cardPayments, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.headers['X-DQFinance-Event'], 'card_payment.due');
  assert.equal(calls[0]!.headers['X-DQFinance-Delivery'], 'card-payment:card-1:2026-10-20');
  assert.deepEqual(calls[0]!.body, {
    event: 'card_payment.due',
    occurredAt: '2026-10-18T15:00:00.000Z',
    cardPayment: {
      cardId: 'card-1',
      name: 'Visa',
      amount: 300,
      currency: 'COP',
      dueOn: '2026-10-20',
      statementMissing: false,
    },
  });
  assert.equal((await checkDueBills(db, USER_ID)).cardPayments, 0);
  assert.equal(calls.length, 1);
});

test('a paid statement gives no warning, nor does one past the lead days (#177)', async () => {
  const { sqlite, db } = setup('2026-10-16T15:00:00Z');
  addHook(sqlite);
  addStatement(sqlite, '2026-09-30', '2026-10-20', 50_000);
  const calls = stubFetch();
  await checkDueBills(db, USER_ID);
  assert.equal(calls.length, 0, 'four days out, one past the three-day lead');

  addPayment(sqlite, 50_000, '2026-10-16T12:00:00Z');
  mock.timers.setTime(Date.parse('2026-10-18T15:00:00Z'));
  await checkDueBills(db, USER_ID, cron());
  assert.equal(calls.length, 0);
});

test('a missing statement is announced without an amount, and recording it later repeats nothing (#177)', async () => {
  const { sqlite, db } = setup();
  addHook(sqlite);
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls = stubFetch();

  await checkDueBills(db, USER_ID, cron());
  assert.deepEqual(calls.map(({ url }) => url).sort(), [HOOK, endpoint].sort());
  const { cardPayment } = calls.find(({ url }) => url === HOOK)!.body as { cardPayment: Record<string, unknown> };
  assert.equal(cardPayment.amount, null);
  assert.equal(cardPayment.statementMissing, true);
  assert.equal(cardPayment.dueOn, '2026-10-20');
  assert.deepEqual(notices(sqlite), [['2026-10-20', 1, 1]]);

  calls.length = 0;
  await recordCardStatement(db, USER_ID, { cardId: 'card-1', payment: 500 });
  await checkDueBills(db, USER_ID, cron());
  await recordCardStatement(db, USER_ID, { cardId: 'card-1', payment: 450 });
  await checkDueBills(db, USER_ID, cron());
  assert.equal(calls.length, 0);

  // The user corrects the payment day: that date was never announced.
  await recordCardStatement(db, USER_ID, { cardId: 'card-1', payment: 450, dueOn: '2026-10-19' });
  await checkDueBills(db, USER_ID, cron());
  assert.equal(calls.length, 2);
});

test('an earlier statement unpaid and a missing one are two announcements, each with its own date (#177)', async () => {
  const { sqlite, db } = setup();
  addHook(sqlite);
  addStatement(sqlite, '2026-08-30', '2026-09-20', 7_000);
  const calls = stubFetch();

  await checkDueBills(db, USER_ID);
  assert.deepEqual(
    calls.map(({ body }) => {
      const { dueOn, amount } = (body as { cardPayment: { dueOn: string; amount: number | null } }).cardPayment;
      return [dueOn, amount];
    }),
    [
      ['2026-09-20', 70],
      ['2026-10-20', null],
    ],
  );
  await checkDueBills(db, USER_ID);
  assert.equal(calls.length, 2);
});

test('each channel owes the date on its own, and a failed hook leaves it open (#177)', async () => {
  const { sqlite, db } = setup();
  addHook(sqlite);
  addHook(sqlite, 'hook-2', HOOK_B);
  let statusB = 500;
  const calls = stubFetch((url) => (url === HOOK_B ? statusB : 204));
  await checkDueBills(db, USER_ID, cron());
  assert.deepEqual(notices(sqlite), [], 'no device and a failed hook: nothing was announced');

  statusB = 204;
  await checkDueBills(db, USER_ID);
  assert.deepEqual(notices(sqlite), [['2026-10-20', 1, 0]]);

  const endpoint = seedPushSubscription(sqlite, USER_ID);
  calls.length = 0;
  await checkDueBills(db, USER_ID, cron());
  assert.deepEqual(
    calls.map(({ url }) => url),
    [endpoint],
  );
  assert.deepEqual(notices(sqlite), [['2026-10-20', 1, 1]]);
});

test('a card deleted while the call ran does not lose the stamp of a bill (#177)', async () => {
  const { sqlite, db } = setup();
  addHook(sqlite);
  sqlite.exec(
    `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES ('bill-1', 'user-1', 'Gym', 5000, 'COP', 'product-1', 'category-1', 'monthly', '2026-10-19', '2026-10-19', 1, 1)`,
  );
  stubFetch(() => {
    sqlite.exec(`DELETE FROM card WHERE id = 'card-1'`);
    return 204;
  });
  await checkDueBills(db, USER_ID);
  assert.equal(sqlite.prepare(`SELECT notified_on AS day FROM recurring_expense`).get()!.day, '2026-10-19');
  assert.deepEqual(notices(sqlite), []);
});

test("another user's card is never announced (#177)", async () => {
  const { sqlite, db } = setup();
  addHook(sqlite);
  sqlite.exec(
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Eva', 'eva@example.com', 1, 1, 1);
     INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at, reminder_lead_days) VALUES ('user-2', 'CO', 'en', 'America/Bogota', 'COP', 1, 3);`,
  );
  const calls = stubFetch();
  assert.equal((await checkDueBills(db, 'user-2')).cardPayments, 0);
  assert.equal(calls.length, 0);
});

// The reminder reads a card in one statement and `listCardCycles` in three: both must agree.
for (const timeZone of ['America/Bogota', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
  test(`the reminder and the card's page ask for the same payments in ${timeZone} (#177)`, async () => {
    const { sqlite, db } = setup('2027-03-10T12:00:00Z');
    // A cut on the 31st closes on February 28th; payments sit on each side of the end of that day.
    sqlite.exec(`UPDATE card SET statement_day = 31, due_day = 12 WHERE id = 'card-1'`);
    sqlite.exec(
      `INSERT INTO card (id, user_id, product_id, kind, name, statement_day, due_day, created_at) VALUES ('card-2', 'user-1', 'product-1', 'credit', 'Master', 20, 5, 1), ('card-3', 'user-1', 'product-1', 'credit', 'No days', NULL, NULL, 1), ('debit', 'user-1', 'product-1', 'debit', 'Debit', NULL, NULL, 1)`,
    );
    addStatement(sqlite, '2027-02-28', '2027-03-12', 100_000);
    addStatement(sqlite, '2027-01-20', '2027-02-05', 9_000, 'card-2');
    for (let hour = 0; hour < 60; hour += 1)
      addPayment(sqlite, 1_000 + hour, new Date(Date.parse('2027-02-28T00:30:00Z') + hour * 3_600_000).toISOString());
    addPayment(sqlite, 5_000, '2027-03-05T12:00:00Z', 'card-1', 'USD');
    addPayment(sqlite, 5_000, '2027-03-20T12:00:00Z');

    const now = new Date();
    const today = '2027-03-10';
    const expected = (await listCardCycles(db, USER_ID, today, timeZone, now)).flatMap((cycle) =>
      cardPayments(cycle).map(({ dueOn, remainingCents }) => [cycle.id, dueOn, remainingCents]),
    );
    const due = dueCardPayments(await cardPaymentScan(db, USER_ID, today), {
      today,
      until: '2027-12-31',
      timeZone,
      now,
    });
    assert.deepEqual(
      due.map(({ cardId, dueOn, remainingCents }) => [cardId, dueOn, remainingCents]).sort(),
      expected.sort(),
    );
    assert.equal(due.length, 3);
  });
}
