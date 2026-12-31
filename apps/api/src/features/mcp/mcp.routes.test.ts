import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Hono } from 'hono';
import type { AuthServerEnv } from '../../app-env.ts';
import { openTestDb } from '../../test/fake-d1.ts';
import { seedAgent, seedCardUser, USER_ID } from '../../test/seed.ts';
import '../../test/ts-imports.ts';

const { createDb } = await import('../../db.ts');
const { mcpRoutes } = await import('./mcp.routes.ts');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const origin = 'https://app.example.com';
const issuer = `${origin}/api/auth`;
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'EdDSA' }] };
// requireMcpAuth reads the keys in-process through the JWT plugin's own endpoint.
const jwtPlugin = { options: {}, endpoints: { getJwks: async () => jwks } };
const auth = {
  $context: Promise.resolve({
    baseURL: issuer,
    adapter: {},
    getPlugin: (id: string) => (id === 'jwt' ? jwtPlugin : undefined),
  }),
} as unknown as AuthServerEnv['Variables']['auth'];

function bearer(sub: string) {
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const header = encode({ alg: 'EdDSA', kid: 'test' });
  const claims = encode({
    sub,
    iss: issuer,
    aud: `${origin}/mcp`,
    azp: 'test-client',
    scope: 'finance:read finance:write',
    iat: Math.floor(Date.now() / 1_000),
    exp: Math.floor(Date.now() / 1_000) + 60,
  });
  const input = `${header}.${claims}`;
  return `Bearer ${input}.${sign(null, Buffer.from(input), privateKey).toString('base64url')}`;
}

function setup(d1: D1Database) {
  const db = createDb(d1);
  return new Hono<AuthServerEnv>()
    .use(async (c, next) => {
      c.set('db', db);
      c.set('auth', auth);
      await next();
    })
    .route('/mcp', mcpRoutes);
}

function request(sub: string, method: string, params?: object) {
  return new Request(`${origin}/mcp`, {
    method: 'POST',
    headers: {
      authorization: bearer(sub),
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
}

test('MCP denies valid tokens for guests and missing users without an execution context', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  seedAgent(sqlite);
  const app = setup(d1);

  const allowed = await app.request(request(USER_ID, 'tools/list'), {}, {});
  assert.equal(allowed.status, 200);

  // Starting over removes the settings and keeps the authorization (#135).
  sqlite.exec('DELETE FROM user_settings');
  const withoutSettings = await app.request(request(USER_ID, 'tools/list'), {}, {});
  assert.equal(withoutSettings.status, 200);

  sqlite.exec('UPDATE user SET is_anonymous = 1');
  for (const sub of [USER_ID, 'missing']) {
    const denied = await app.request(request(sub, 'tools/list'), {}, {});
    assert.equal(denied.status, 403);
    assert.equal(((await denied.json()) as { error: string }).error, 'forbidden');
  }
});

test('MCP create_transaction responds before its scheduled push finishes', { timeout: 5_000 }, async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  seedAgent(sqlite);
  let release!: () => void;
  const holdPush = new Promise<void>((resolve) => {
    release = resolve;
  });
  t.after(release);
  const prepare = d1.prepare.bind(d1);
  t.mock.method(d1, 'prepare', (sql: string) => {
    const statement = prepare(sql);
    if (!sql.includes('"push_subscription"')) return statement;
    const bind = statement.bind.bind(statement);
    t.mock.method(statement, 'bind', (...params: unknown[]) => {
      const bound = bind(...params);
      const raw = bound.raw.bind(bound);
      t.mock.method(bound, 'raw', async () => {
        await holdPush;
        return raw();
      });
      return bound;
    });
    return statement;
  });
  const tasks: Promise<unknown>[] = [];
  const response = await setup(d1).request(
    request(USER_ID, 'tools/call', {
      name: 'create_transaction',
      arguments: {
        type: 'expense',
        amount: 20,
        source: { type: 'product', id: 'product-1' },
        categoryId: 'category-1',
      },
    }),
    {},
    { VAPID_SUBJECT: 'mailto:push@example.com', VAPID_PUBLIC_KEY: 'unused', VAPID_PRIVATE_KEY: 'unused' },
    {
      waitUntil(task) {
        tasks.push(task);
      },
      passThroughOnException() {},
      props: {},
    },
  );

  assert.equal(response.status, 200);
  const body = await response.text();
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM "transaction"').get()?.count, 1, body);
  // An expense schedules two tasks after the response: its push and its budget check (#57).
  assert.equal(tasks.length, 2);
  release();
  await Promise.all(tasks);
});

test('MCP: an agent follows nextCursor to the end of each list, and the last page has none', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  seedAgent(sqlite);
  for (let index = 0; index < 5; index += 1) {
    sqlite.exec(`
      INSERT INTO "transaction" (id, user_id, type, amount_cents, currency, product_id, category_id, title, occurred_at, created_at)
      VALUES ('movement-${index}', 'user-1', 'expense', 100, 'COP', 'product-1', 'category-1', 'Coffee', 1000, 1);
      INSERT INTO transfer (id, user_id, from_product_id, to_card_id, sent_amount_cents, sent_currency,
        received_amount_cents, received_currency, sent_at, created_at)
      VALUES ('transfer-${index}', 'user-1', 'product-1', 'card-1', 100, 'COP', 100, 'COP', 1000, 1);
    `);
  }
  const app = setup(d1);

  for (const [name, list, filters] of [
    ['list_transactions', 'transactions', {}],
    ['search_transactions', 'results', { q: 'coffee' }],
    ['list_transfers', 'transfers', {}],
  ] as const) {
    const pages: number[] = [];
    let cursor: string | undefined;
    do {
      const call = { name, arguments: { ...filters, limit: 2, cursor } };
      const response = await app.request(request(USER_ID, 'tools/call', call), {}, {});
      const text = await response.text();
      const { result } = JSON.parse(text.replace(/^[\s\S]*?data: /, '')) as {
        result: { structuredContent: Record<string, unknown> };
      };
      const content = result.structuredContent;
      pages.push((content[list] as unknown[]).length);
      cursor = content.nextCursor as string | undefined;
      assert.equal('nextCursor' in content, pages.length < 3, name);
    } while (cursor && pages.length < 5);
    assert.deepEqual(pages, [2, 2, 1], name);
  }
});

test('MCP announces the version of the release', async (t) => {
  const { sqlite, d1 } = openTestDb();
  t.after(() => sqlite.close());
  seedCardUser(sqlite);
  seedAgent(sqlite);

  const response = await setup(d1).request(
    request(USER_ID, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    }),
    {},
    {},
  );

  const text = await response.text();
  const { result } = JSON.parse(text.replace(/^[\s\S]*?data: /, '')) as {
    result: { serverInfo: { version: string } };
  };
  // The root manifest, not the one the server reads: `version:bump` keeps them equal.
  const root = JSON.parse(readFileSync(`${import.meta.dirname}/../../../../../package.json`, 'utf8'));
  assert.equal(result.serverInfo.version, root.version);
});
