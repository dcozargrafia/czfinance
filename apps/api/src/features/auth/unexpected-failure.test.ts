import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { createTestApp } from '../../test/app.ts';
import '../../test/ts-imports.ts';

const { createInvite } = await import('../admin/invites.ts');
const { createAuth } = await import('./auth.ts');

const ORIGIN = 'https://app.test';
const PASSWORD = 'password123';

const post = (body: object) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: ORIGIN },
  body: JSON.stringify(body),
});

/** Runs something and returns what it answered with every line written to the console meanwhile. */
async function logged<T>(run: () => T | Promise<T>) {
  const mocks = (['log', 'warn', 'error'] as const).map((level) => mock.method(console, level, () => {}));
  try {
    const result = await run();
    const calls = mocks.flatMap(({ mock: { calls } }) => calls.map((call) => call.arguments as unknown[]));
    return { result, lines: calls.map((args) => args.map(String).join(' ')) };
  } finally {
    for (const { mock: method } of mocks) method.restore();
  }
}

const signIn = (app: ReturnType<typeof createTestApp>, email: string) =>
  app.request('/api/auth/sign-in/email', post({ email, password: PASSWORD }));

test('a query that fails while signing in is logged once, without the email, and answered as JSON', async () => {
  const app = createTestApp();
  app.sqlite.exec('ALTER TABLE user RENAME TO user_gone');
  const { result, lines } = await logged(() => signIn(app, 'secret@example.com'));

  assert.equal(result.status, 500);
  assert.equal(((await result.json()) as { code: string }).code, 'internal');
  const failures = lines.filter((line) => line.includes('Failed query'));
  assert.deepEqual(
    failures.map((line) => JSON.parse(line).event),
    ['http.unhandled_error'],
  );
  assert.match(failures.join(), /from \\"user\\"/);
  assert.equal(lines.join('\n').includes('secret@example.com'), false);
});

test("Better Auth's own messages leave out the values that come with them", async () => {
  const app = createTestApp();
  const { userId } = await app.signUp('ana@example.com');
  app.sqlite.exec('ALTER TABLE account RENAME TO account_gone');
  const { lines } = await logged(() => signIn(app, 'ana@example.com'));

  const library = lines.map((line) => JSON.parse(line)).filter(({ event }) => event === 'auth.library');
  assert.ok(library.some(({ message }) => message === 'Failed to query fallback join for model account:'));
  assert.equal(lines.join('\n').includes(userId), false);
});

test('a refused sign-in is still answered by Better Auth, over HTTP and called directly', async () => {
  const app = createTestApp();
  const { result } = await logged(() => signIn(app, 'nobody@example.com'));
  assert.equal(result.status, 401);
  assert.equal(((await result.json()) as { code: string }).code, 'INVALID_EMAIL_OR_PASSWORD');

  const { drizzleAdapter } = await import('better-auth/adapters/drizzle');
  const { schema } = await import('../../db.ts');
  const auth = createAuth(app.env, ORIGIN, drizzleAdapter(app.db, { provider: 'sqlite', schema }));
  const direct = () => auth.api.signInEmail({ body: { email: 'nobody@example.com', password: PASSWORD } });
  await logged(() => assert.rejects(direct(), (error: { statusCode?: number }) => error.statusCode === 401));

  app.sqlite.exec('ALTER TABLE user RENAME TO user_gone');
  await logged(() => assert.rejects(direct(), /^Error: Failed query/));
});

/** An invite-only instance with an invite of three uses, whose next insert into `table` fails. */
async function failingInvitedSignUp(table: 'user' | 'session') {
  const app = createTestApp();
  const admin = await app.signUp('admin@example.com');
  app.sqlite.exec(
    `INSERT INTO instance_settings (id, registration_mode, demo_enabled, updated_at) VALUES ('default', 'invite_only', 1, 1)`,
  );
  const { token } = await createInvite(app.db, admin.userId, ORIGIN, { maxUses: 3 });
  app.sqlite.exec(`CREATE TRIGGER fail BEFORE INSERT ON ${table} BEGIN SELECT RAISE(ABORT, 'refused'); END`);
  const body = { name: 'Bob', email: 'bob@example.com', password: PASSWORD, confirmPassword: PASSWORD };
  const { result, lines } = await logged(() =>
    app.request('/api/auth/sign-up/email', post({ ...body, inviteCode: token })),
  );
  const count = (sql: string) => (app.sqlite.prepare(sql).get() as { n: number }).n;
  return {
    status: result.status,
    lines,
    uses: count('SELECT uses_count AS n FROM invite'),
    accounts: count("SELECT count(*) AS n FROM user WHERE email = 'bob@example.com'"),
  };
}

test('an invited sign-up that fails spends a use only when it created the account', async () => {
  const before = await failingInvitedSignUp('user');
  assert.deepEqual([before.status, before.uses, before.accounts], [422, 0, 0]);

  const after = await failingInvitedSignUp('session');
  assert.deepEqual([after.status, after.uses, after.accounts], [500, 1, 1]);

  assert.equal([...before.lines, ...after.lines].join('\n').includes('bob@example.com'), false);
});
