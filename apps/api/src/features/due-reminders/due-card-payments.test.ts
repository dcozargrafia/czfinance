import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, mock, test } from 'node:test';
import type { Db } from '../../db.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedPushSubscription, vapidConfig } from '../../test/push-provider.ts';
import { seedCardUser, TIMEZONE, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { sendDueReminders } = await import('./send-due-reminders.ts');
const { cardPaymentScan, dueCardPayments } = await import('./due-card-payments.ts');
const { listCardCycles } = await import('../card-statements/list-card-cycles.ts');
const { cardPayments } = await import('../card-statements/card-payments.ts');
const { recordCardStatement } = await import('../card-statements/record-card-statement.ts');

const originalFetch = globalThis.fetch;
afterEach(() => {
  mock.timers.reset();
  globalThis.fetch = originalFetch;
});

// 18 October in Bogota. The card cuts on September 30th and is paid on October 20th, inside three days.
const pinClock = (now = '2026-10-18T15:00:00Z') => mock.timers.enable({ apis: ['Date'], now: new Date(now) });

/** Replaces fetch with a push service that accepts everything. Returns the endpoints called. */
const stubFetch = (onCall: () => void = () => {}) => {
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    onCall();
    return new Response(null, { status: 201 });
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
    .prepare(`SELECT due_on FROM card_payment_notice ORDER BY due_on`)
    .all()
    .map((row) => row.due_on);
const settings = () => ({ timezone: TIMEZONE, reminderLeadDays: 3, locale: 'en' as const, push: vapidConfig() });
/** The payments the next run would announce: their date and what is left to pay. */
const owed = async (db: Db) =>
  dueCardPayments(await cardPaymentScan(db, USER_ID, '2026-10-18'), {
    today: '2026-10-18',
    until: '2026-10-21',
    timeZone: TIMEZONE,
    now: new Date(),
  }).map(({ dueOn, remainingCents }) => [dueOn, remainingCents]);

test('a card payment is announced once, with its date and what is left (#177)', async () => {
  const { sqlite, db } = setup();
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  addStatement(sqlite, '2026-09-30', '2026-10-20', 50_000);
  addPayment(sqlite, 20_000, '2026-10-05T15:00:00Z');
  const calls = stubFetch();

  assert.deepEqual(await owed(db), [['2026-10-20', 30_000]]);
  assert.equal((await sendDueReminders(db, USER_ID, settings())).cardPayments, 1);
  assert.deepEqual(calls, [endpoint]);
  assert.deepEqual(notices(sqlite), ['2026-10-20']);
  assert.equal((await sendDueReminders(db, USER_ID, settings())).cardPayments, 0);
  assert.equal(calls.length, 1);
});

test('a paid statement gives no warning, nor does one past the lead days (#177)', async () => {
  const { sqlite, db } = setup('2026-10-16T15:00:00Z');
  seedPushSubscription(sqlite, USER_ID);
  addStatement(sqlite, '2026-09-30', '2026-10-20', 50_000);
  const calls = stubFetch();
  await sendDueReminders(db, USER_ID, settings());
  assert.equal(calls.length, 0, 'four days out, one past the three-day lead');

  addPayment(sqlite, 50_000, '2026-10-16T12:00:00Z');
  mock.timers.setTime(Date.parse('2026-10-18T15:00:00Z'));
  await sendDueReminders(db, USER_ID, settings());
  assert.equal(calls.length, 0);
});

test('a missing statement is announced without an amount, and recording it later repeats nothing (#177)', async () => {
  const { sqlite, db } = setup();
  const endpoint = seedPushSubscription(sqlite, USER_ID);
  const calls = stubFetch();

  assert.deepEqual(await owed(db), [['2026-10-20', null]]);
  await sendDueReminders(db, USER_ID, settings());
  assert.deepEqual(calls, [endpoint]);
  assert.deepEqual(notices(sqlite), ['2026-10-20']);

  await recordCardStatement(db, USER_ID, { cardId: 'card-1', payment: 500 });
  await sendDueReminders(db, USER_ID, settings());
  await recordCardStatement(db, USER_ID, { cardId: 'card-1', payment: 450 });
  await sendDueReminders(db, USER_ID, settings());
  assert.equal(calls.length, 1);

  // The user corrects the payment day: that date was never announced.
  await recordCardStatement(db, USER_ID, { cardId: 'card-1', payment: 450, dueOn: '2026-10-19' });
  await sendDueReminders(db, USER_ID, settings());
  assert.equal(calls.length, 2);
});

test('an earlier statement unpaid and a missing one are two announcements, each with its own date (#177)', async () => {
  const { sqlite, db } = setup();
  seedPushSubscription(sqlite, USER_ID);
  addStatement(sqlite, '2026-08-30', '2026-09-20', 7_000);
  const calls = stubFetch();

  assert.deepEqual(await owed(db), [
    ['2026-09-20', 7_000],
    ['2026-10-20', null],
  ]);
  await sendDueReminders(db, USER_ID, settings());
  assert.equal(calls.length, 2);
  await sendDueReminders(db, USER_ID, settings());
  assert.equal(calls.length, 2);
});

test('with no device the payment is still owed, and it is announced once one is added (#177)', async () => {
  const { sqlite, db } = setup();
  const calls = stubFetch();
  await sendDueReminders(db, USER_ID, settings());
  assert.deepEqual(notices(sqlite), []);

  const endpoint = seedPushSubscription(sqlite, USER_ID);
  await sendDueReminders(db, USER_ID, settings());
  assert.deepEqual(calls, [endpoint]);
  assert.deepEqual(notices(sqlite), ['2026-10-20']);
});

test('the payments the time limit leaves out are still owed', async () => {
  const { sqlite, db } = setup();
  seedPushSubscription(sqlite, USER_ID);
  for (let index = 0; index < 6; index += 1)
    sqlite
      .prepare(
        `INSERT INTO card (id, user_id, product_id, kind, name, statement_day, due_day, created_at) VALUES (?, ?, 'product-1', 'credit', 'Visa', 30, 20, 1)`,
      )
      .run(`visa-${index}`, USER_ID);
  // Each answer takes four seconds of the twenty one delivery may keep starting messages.
  const calls = stubFetch(() => mock.timers.setTime(Date.now() + 4_000));

  assert.equal((await sendDueReminders(db, USER_ID, settings())).push.sent, 5);
  assert.equal(notices(sqlite).length, 5);
  assert.equal((await sendDueReminders(db, USER_ID, settings())).push.sent, 2);
  assert.equal(notices(sqlite).length, 7);
  assert.equal(calls.length, 7);
});

test('a card deleted while the push ran does not lose the stamp of a bill (#177)', async () => {
  const { sqlite, db } = setup();
  seedPushSubscription(sqlite, USER_ID);
  sqlite.exec(
    `INSERT INTO recurring_expense (id, user_id, name, amount_cents, currency, product_id, category_id, frequency, starts_on, next_due_on, active, created_at) VALUES ('bill-1', 'user-1', 'Gym', 5000, 'COP', 'product-1', 'category-1', 'monthly', '2026-10-19', '2026-10-19', 1, 1)`,
  );
  stubFetch(() => sqlite.exec(`DELETE FROM card WHERE id = 'card-1'`));
  await sendDueReminders(db, USER_ID, settings());
  assert.equal(sqlite.prepare(`SELECT push_notified_on AS day FROM recurring_expense`).get()!.day, '2026-10-19');
  assert.deepEqual(notices(sqlite), []);
});

test("another user's card is never announced (#177)", async () => {
  const { sqlite, db } = setup();
  sqlite.exec(
    `INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('user-2', 'Eva', 'eva@example.com', 1, 1, 1);
     INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at, reminder_lead_days) VALUES ('user-2', 'CO', 'en', 'America/Bogota', 'COP', 1, 3);`,
  );
  seedPushSubscription(sqlite, 'user-2');
  const calls = stubFetch();
  assert.equal((await sendDueReminders(db, 'user-2', settings())).cardPayments, 0);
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
