import assert from 'node:assert/strict';
import type { ImportView } from '../features/transactions/import-transactions.ts';
import { createTestApp } from './app.ts';
import { seedConsent, seedProduct, seedSettings, stored } from './bank-sync-provider.ts';

const { startOfDayIn } = await import('../shared/day-range.ts');
const { getBalances } = await import('../features/balances/get-balances.ts');

type Source = { type: 'product' | 'card' | 'cash_wallet'; id: string };
type Body = Record<string, unknown>;

/** Runs `work` and counts what D1 does: a batch is one query, as D1 bills it. */
async function countQueries<T>(d1: D1Database, work: () => Promise<T>) {
  const { prepare, batch } = d1;
  let statements = 0;
  let batched = 0;
  let batches = 0;
  d1.prepare = (sql) => {
    statements += 1;
    return prepare.call(d1, sql);
  };
  d1.batch = (async (list: D1PreparedStatement[]) => {
    batches += 1;
    batched += list.length;
    return batch.call(d1, list);
  }) as D1Database['batch'];
  try {
    const result = await work();
    return { result, queries: statements - batched + batches };
  } finally {
    Object.assign(d1, { prepare, batch });
  }
}

/** Two accounts of two banks and a credit card on the first, with the calls the transfer flows need. */
export async function transferWorld() {
  const app = createTestApp();
  const { userId, cookie } = await app.signUp();
  seedSettings(app.sqlite, userId, 'America/Bogota');
  app.sqlite.prepare(`insert into user_currency (user_id, code, created_at) values (?, 'USD', 1)`).run(userId);
  for (const id of ['account', 'savings']) seedProduct(app.sqlite, userId, id);
  app.sqlite.exec(`
    update product set name = id;
    insert into card (id, user_id, product_id, kind, name, created_at) values
      ('visa', '${userId}', 'account', 'credit', 'Visa', 1), ('debit', '${userId}', 'account', 'debit', 'Debit', 1);
    insert into category (id, user_id, name, kind, created_at) values ('food', '${userId}', 'Food', 'expense', 1);
  `);
  seedConsent(app.sqlite, userId, { id: 'connection', aspspName: 'Openbank' }, [
    { hash: 'hash', uid: 'link', productId: 'account' },
    { hash: 'hash-2', uid: 'link-2', productId: 'savings' },
  ]);
  const ACCOUNT: Source = { type: 'product', id: 'account' };
  const SAVINGS: Source = { type: 'product', id: 'savings' };
  const VISA: Source = { type: 'card', id: 'visa' };

  const call = async (path: string, body?: object, method = body ? 'POST' : 'GET') => {
    const res = await app.request(`/api${path}`, body ? stored(cookie, body, method) : { method, headers: { cookie } });
    return { status: res.status, body: (await res.json()) as Body };
  };
  const ok = async <T = Body>(path: string, body?: object, method?: string) => {
    const res = await call(path, body, method);
    assert.ok(res.status < 300, `${path}: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body as T;
  };
  const send = (rows: object[], source: Source, dryRun: boolean) =>
    ok<ImportView>('/transactions/import', { source, rows, dryRun });
  const preview = (rows: object[], source = ACCOUNT) => send(rows, source, true);
  const run = (rows: object[], source = ACCOUNT) => send(rows, source, false);
  /** Imports the rows with the first transfer each one may be. */
  const join = async (rows: object[], source = ACCOUNT) => {
    const seen = await preview(rows, source);
    const result = await run(
      rows.map((row, index) => ({ ...row, transfer: seen.rows[index]!.transfers[0]!.key })),
      source,
    );
    assert.equal(result.matched, rows.length);
  };
  const rowsOf = (sql: string) => app.sqlite.prepare(sql).all() as Record<string, string | number | null>[];

  return {
    ...app,
    userId,
    cookie,
    ACCOUNT,
    SAVINGS,
    VISA,
    call,
    ok,
    preview,
    run,
    join,
    refused: async (rows: object[]) =>
      (await call('/transactions/import', { source: ACCOUNT, rows, dryRun: false })).body.code,
    /** 200.00 on 10 November from the account, unless told otherwise. */
    transfer: (over: Body) =>
      ok<{ id: string; settledRecurring: Body | null }>('/transfers', {
        from: ACCOUNT,
        amount: 200,
        sentAt: '2026-11-10T15:00:00.000Z',
        ...over,
      }),
    convert: (body: object) => ok<{ transferId: string; settledRecurring: Body | null }>('/transfers/convert', body),
    undo: (id: string) => ok(`/transfers/${id}/undo-conversion`, {}),
    bill: (amount: number, startsOn: string) =>
      ok('/recurring-expenses', {
        name: 'Rent',
        amount,
        source: ACCOUNT,
        categoryId: 'food',
        frequency: 'monthly',
        startsOn,
      }),
    spendOnCard: (amount: number, currency = 'EUR', primaryAmount?: number) =>
      ok('/transactions', {
        type: 'expense',
        amount,
        currency,
        primaryAmount,
        source: VISA,
        categoryId: 'food',
        title: 'PURCHASE',
        occurredAt: '2026-10-20T15:00:00.000Z',
      }),
    /** The user writes down what the card owes at that moment. */
    adjustCard: (at: string, observedCents: number) =>
      app.sqlite
        .prepare(
          `insert into balance_adjustment (id, user_id, card_id, currency, observed_balance_cents, delta_cents, adjusted_at, created_at)
           values ('adjustment', ?, 'visa', 'EUR', ?, 0, ?, 1)`,
        )
        .run(userId, observedCents, Date.parse(at)),
    movements: () =>
      rowsOf(`select id, type, title, amount_cents as cents from "transaction" order by occurred_at, title`) as {
        id: string;
        type: string;
        title: string | null;
        cents: number;
      }[],
    transfers: () =>
      rowsOf(
        `select id, sent_amount_cents as sent, received_amount_cents as received, sent_at as sentAt, received_at as receivedAt,
          bank_lines as lines, bank_charge_ids as ids, converted_from as converted, paid_due_on as paidDueOn from transfer order by sent_at`,
      ) as {
        id: string;
        sent: number;
        sentAt: number;
        receivedAt: number | null;
        [key: string]: string | number | null;
      }[],
    money: async () => {
      const { accounts, creditCards } = await getBalances(app.db, userId);
      const balance = (id: string) => accounts.find(({ ref }) => ref.id === id)!.balanceCents;
      const visa = creditCards.find(({ ref }) => ref.id === 'visa')!;
      return { account: balance('account'), savings: balance('savings'), debt: visa.totalCents };
    },
    startOf: (day: string) => startOfDayIn('America/Bogota', day).getTime(),
    counted: <T>(work: () => Promise<T>) => countQueries(app.d1, work),
  };
}
