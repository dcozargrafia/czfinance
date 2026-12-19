import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import type { createTestApp } from './app.ts';

/**
 * The fake Enable Banking provider the bank-sync HTTP tests talk to: a stubbed global `fetch` that
 * records every call (with its bearer token) and answers from the scenario each test gives it.
 * Nothing here reaches the network.
 */

/** A 32-byte instance secret in the base64 the Worker secret holds. */
export const BANK_KEY = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));

export const APP_ID = '6b6b5a3e-6f2f-4d9a-9a51-1d3c1a0f5f11';

const pemOf = (der: ArrayBuffer) => {
  const body = btoa(String.fromCharCode(...new Uint8Array(der)));
  return `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
};

/** One RSA pair for the whole file: generating one is the slowest thing here. */
let keysPromise: Promise<{ pem: string; publicKey: CryptoKey }> | null = null;
export const keys = () => {
  keysPromise ??= (async () => {
    const generated = await crypto.subtle.generateKey(
      { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
      true,
      ['sign', 'verify'],
    );
    if (!('privateKey' in generated)) throw new Error('expected a key pair');
    const der = await crypto.subtle.exportKey('pkcs8', generated.privateKey);
    if (!(der instanceof ArrayBuffer)) throw new Error('expected PKCS#8 bytes');
    return { pem: pemOf(der), publicKey: generated.publicKey };
  })();
  return keysPromise;
};

export const fromBase64url = (value: string) => {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
};

export const jsonOfBase64url = (value: string) => JSON.parse(atob(value.replace(/-/g, '+').replace(/_/g, '/')));

/** A call the API made to Enable Banking, with its bearer token kept for the assertions. */
export type ProviderCall = {
  method: string;
  path: string;
  /** The query string as a plain object: the sync's window and its page key. */
  query: Record<string, string>;
  body: Record<string, unknown> | undefined;
  token: string;
  /** The bound the client gave the request, so a stub can answer only when it fires. */
  signal: AbortSignal | null;
  /** Every header the call carried, named the way `Headers` stores it (lowercase). */
  headers: Record<string, string>;
};

export const SAN_A = {
  name: 'Banco Santander',
  country: 'ES',
  logo: 'https://cdn.enablebanking.com/santander.png',
  maximum_consent_validity: 15_552_000,
  psu_types: ['personal'],
};

export const OPENBANK = {
  name: 'Openbank',
  country: 'ES',
  maximum_consent_validity: 15_552_000,
  psu_types: ['personal'],
};

/** A session answer in the shape Enable Banking sends. */
export const sessionOf = (
  sessionId: string,
  accounts: { hash: string; uid: string; iban: string; name: string; currency?: string }[],
) => ({
  session_id: sessionId,
  status: 'AUTHORIZED',
  access: { valid_until: '2027-06-01T10:00:00+00:00' },
  accounts: accounts.map((account) => ({
    uid: account.uid,
    identification_hash: account.hash,
    name: account.name,
    currency: account.currency ?? 'EUR',
    cash_account_type: 'CACC',
    account_id: { iban: account.iban },
  })),
});

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export type Provider = (call: ProviderCall) => Response | Promise<Response>;

/** Stands in for Enable Banking: records every call and answers through `provider`. */
export function stubProvider(provider: Provider) {
  const calls: ProviderCall[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://api.enablebanking.com') throw new Error(`unexpected fetch to ${url.origin}`);
    const headers = new Headers(init?.headers);
    const call = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined,
      token: (headers.get('authorization') ?? '').replace('Bearer ', ''),
      signal: init?.signal ?? null,
      headers: Object.fromEntries(headers.entries()),
    };
    calls.push(call);
    return provider(call);
  }) as typeof fetch;
  return {
    calls,
    paths: () => calls.map((call) => `${call.method} ${call.path}`),
    of: (path: string) => calls.filter((call) => call.path === path),
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

/** A page of movements in the shape `GET /accounts/{uid}/transactions` answers with. */
export const transactionsPage = (transactions: unknown[], continuationKey?: string) =>
  json(continuationKey === undefined ? { transactions } : { transactions, continuation_key: continuationKey });

/** A movement with the columns the design's validation found on every row. */
export const movementOf = (overrides: Record<string, unknown> = {}) => ({
  entry_reference: 'ref-1',
  status: 'BOOK',
  credit_debit_indicator: 'DBIT',
  transaction_amount: { amount: '45.50', currency: 'EUR' },
  booking_date: '2026-11-20',
  remittance_information: ['Compra'],
  ...overrides,
});

/** The provider a happy path talks to: two banks, auth URLs that carry the state back, sessions. */
export const happyProvider =
  (session: () => unknown): Provider =>
  (call) => {
    if (call.path === '/aspsps') return json({ aspsps: [SAN_A, OPENBANK] });
    if (call.path === '/auth') return json({ url: `https://bank.example/authorize?state=${String(call.body?.state)}` });
    if (call.path === '/sessions' && call.method === 'POST') return json(session());
    // Mapping an account fetches its last 90 days: a happy path has nothing to bring.
    if (call.path.endsWith('/transactions')) return json({ transactions: [] });
    if (call.path.startsWith('/sessions/') && call.method === 'DELETE') return json({});
    return json({ error: 'UNEXPECTED', message: 'not part of the test' }, 418);
  };

type Request = ReturnType<typeof createTestApp>['request'];

/** A request with a JSON body and the session cookie. */
export const stored = (cookie: string, body: unknown, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json', cookie },
  body: JSON.stringify(body),
});

/** Stores a credential through the API, the way Settings does. */
export async function connectCredentials(request: Request, cookie: string, appId = APP_ID) {
  const { pem } = await keys();
  const res = await request('/api/bank-sync/credentials', stored(cookie, { appId, privateKey: pem }, 'PUT'));
  assert.equal(res.status, 200);
}

export type ConnectionRow = {
  id: string;
  user_id: string;
  aspsp_name: string;
  aspsp_country: string;
  session_id: string | null;
  valid_until: number | null;
  status: string;
  auth_state: string | null;
  created_at: number;
};

export const connectionRows = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(
      'select id, user_id, aspsp_name, aspsp_country, session_id, valid_until, status, auth_state, created_at from bank_connection order by created_at, id',
    )
    .all() as ConnectionRow[];

export type LinkRow = {
  id: string;
  user_id: string;
  connection_id: string;
  identification_hash: string;
  eb_account_uid: string;
  display_name: string | null;
  currency: string;
  iban_last4: string | null;
  product_id: string | null;
};

export const linkRows = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(
      'select id, user_id, connection_id, identification_hash, eb_account_uid, display_name, currency, iban_last4, product_id from bank_account_link order by identification_hash',
    )
    .all() as LinkRow[];

/** A product for a user: what a link is mapped to. */
export function seedProduct(sqlite: DatabaseSync, userId: string, id: string, currency = 'EUR') {
  sqlite.prepare(`INSERT INTO bank (id, user_id, name, created_at) VALUES (?, ?, 'Bank', 1)`).run(`bank-${id}`, userId);
  sqlite
    .prepare(`INSERT INTO bank_account (id, user_id, bank_id, name, created_at) VALUES (?, ?, ?, 'Checking', 1)`)
    .run(`account-${id}`, userId, `bank-${id}`);
  sqlite
    .prepare(
      `INSERT INTO product (id, user_id, bank_account_id, type, name, currency, created_at) VALUES (?, ?, ?, 'savings', 'Hucha', ?, 1)`,
    )
    .run(id, userId, `account-${id}`, currency);
}

/** Starts a connection through the API and returns the single-use state the provider was given. */
export async function startConnection(
  request: Request,
  cookie: string,
  provider: ReturnType<typeof stubProvider>,
  aspspName = 'Banco Santander',
) {
  const res = await request('/api/bank-sync/connections', stored(cookie, { aspspName, country: 'ES' }));
  assert.equal(res.status, 200);
  const body = (await res.json()) as { url: string };
  const auth = provider.of('/auth').at(-1)!;
  return { url: body.url, state: String(auth.body?.state) };
}

/** Where the callback sent the browser, as an absolute URL: origin, path and result flag. */
export const redirectPath = (res: Response) => {
  assert.equal(res.status, 302);
  const location = new URL(res.headers.get('location')!);
  return `${location.origin}${location.pathname}${location.search}`;
};

/** A live consent with the accounts a callback would have left, written straight into D1. */
export function seedConsent(
  sqlite: DatabaseSync,
  userId: string,
  consent: {
    id: string;
    aspspName?: string;
    createdAt?: number;
    validUntil?: number | null;
    status?: 'active' | 'expired';
    /** Each consent carries its own session at the bank; a connection that never finished has none. */
    sessionId?: string | null;
  },
  links: { hash: string; uid: string; currency?: string; productId: string | null; syncedThrough?: string | null }[],
) {
  sqlite
    .prepare(
      `INSERT INTO bank_connection (id, user_id, aspsp_name, aspsp_country, session_id, valid_until, status, created_at) VALUES (?, ?, ?, 'ES', ?, ?, ?, ?)`,
    )
    .run(
      consent.id,
      userId,
      consent.aspspName ?? 'Banco Santander',
      consent.sessionId === undefined ? 'session-1' : consent.sessionId,
      consent.validUntil ?? 1_800_000_000_000,
      consent.status ?? 'active',
      consent.createdAt ?? 1,
    );
  for (const link of links) {
    sqlite
      .prepare(
        `INSERT INTO bank_account_link (id, user_id, connection_id, identification_hash, eb_account_uid, display_name, currency, iban_last4, product_id, synced_through) VALUES (?, ?, ?, ?, ?, 'Cuenta', ?, '1332', ?, ?)`,
      )
      .run(
        link.uid,
        userId,
        consent.id,
        link.hash,
        link.uid,
        link.currency ?? 'EUR',
        link.productId,
        link.syncedThrough ?? null,
      );
  }
}

/** The user's settings: onboarding done, in UTC unless the test says otherwise. */
export function seedSettings(sqlite: DatabaseSync, userId: string, timezone = 'UTC', primaryCurrency = 'EUR') {
  sqlite
    .prepare(
      `INSERT INTO user_settings (user_id, country, locale, timezone, primary_currency, onboarded_at) VALUES (?, 'ES', 'en', ?, ?, 1)`,
    )
    .run(userId, timezone, primaryCurrency);
  sqlite.prepare(`INSERT INTO user_currency (user_id, code, created_at) VALUES (?, ?, 1)`).run(userId, primaryCurrency);
}

/** One movement waiting in the inbox, in the shape a fetch stores it. */
export function seedSyncRow(
  sqlite: DatabaseSync,
  userId: string,
  row: {
    id?: string;
    linkId: string;
    externalId: string;
    type?: 'income' | 'expense';
    amountCents?: number;
    bookedOn?: string;
    title?: string | null;
    description?: string | null;
    status?: 'pending' | 'accepted' | 'dismissed';
    /** The movement this row was booked as, once accepted. */
    transactionId?: string | null;
  },
) {
  const id = row.id ?? crypto.randomUUID();
  sqlite
    .prepare(
      `INSERT INTO bank_sync_row (id, user_id, link_id, external_id, type, amount_cents, booked_on, title, description, status, transaction_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    )
    .run(
      id,
      userId,
      row.linkId,
      row.externalId,
      row.type ?? 'expense',
      row.amountCents ?? 4550,
      row.bookedOn ?? '2026-11-20',
      row.title === undefined ? 'Compra' : row.title,
      row.description ?? null,
      row.status ?? 'pending',
      row.transactionId ?? null,
    );
  return id;
}

/** A movement the user already has on a product, for the duplicate rules to find. */
export function seedMovement(
  sqlite: DatabaseSync,
  userId: string,
  movement: {
    id?: string;
    productId: string;
    type?: 'income' | 'expense';
    amountCents?: number;
    currency?: string;
    title?: string | null;
    occurredAt?: number;
  },
) {
  const categoryId = `category-${movement.id ?? movement.productId}`;
  sqlite
    .prepare(`INSERT OR IGNORE INTO category (id, user_id, name, kind, created_at) VALUES (?, ?, 'Food', ?, 1)`)
    .run(categoryId, userId, movement.type ?? 'expense');
  sqlite
    .prepare(
      `INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      movement.id ?? crypto.randomUUID(),
      userId,
      movement.type ?? 'expense',
      movement.amountCents ?? 4550,
      movement.currency ?? 'EUR',
      movement.productId,
      categoryId,
      movement.title ?? null,
      movement.occurredAt ?? Date.parse('2026-11-20T12:00:00Z'),
    );
}

export const transactionRows = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(
      'select id, user_id, type, amount_cents, currency, product_id, category_id, title, external_id, occurred_at from "transaction" order by external_id, id',
    )
    .all() as {
    id: string;
    user_id: string;
    type: string;
    amount_cents: number;
    currency: string;
    product_id: string | null;
    category_id: string;
    title: string | null;
    external_id: string | null;
    occurred_at: number;
  }[];

export const transferRows = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(
      'select id, user_id, from_product_id, to_product_id, sent_amount_cents, sent_currency, received_amount_cents, sent_at from transfer order by id',
    )
    .all() as {
    id: string;
    user_id: string;
    from_product_id: string | null;
    to_product_id: string | null;
    sent_amount_cents: number;
    sent_currency: string;
    received_amount_cents: number;
    sent_at: number;
  }[];

export type SyncRow = {
  id: string;
  user_id: string;
  link_id: string;
  external_id: string;
  type: string;
  amount_cents: number;
  booked_on: string;
  title: string | null;
  description: string | null;
  status: string;
  transaction_id: string | null;
  pair_row_id: string | null;
};

export const syncRows = (sqlite: DatabaseSync) =>
  sqlite
    .prepare(
      'select id, user_id, link_id, external_id, type, amount_cents, booked_on, title, description, status, transaction_id, pair_row_id from bank_sync_row order by external_id, id',
    )
    .all() as SyncRow[];

/** Where each link's window stands, by link id. */
export const linkWindows = (sqlite: DatabaseSync) =>
  Object.fromEntries(
    (
      sqlite.prepare('select id, synced_through from bank_account_link order by id').all() as {
        id: string;
        synced_through: string | null;
      }[]
    ).map((row) => [row.id, row.synced_through]),
  );
