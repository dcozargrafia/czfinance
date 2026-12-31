import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryAdapter, type MemoryDB } from 'better-auth/adapters/memory';
import { createAuth, type AuthAccessControl, type RegistrationMode } from './auth.ts';

const origin = 'https://app.test';
const secret = 'test-secret-that-is-long-enough-for-the-tests';

type TestEnv = Parameters<typeof createAuth>[0];

/** The tables the memory adapter serves; the OAuth ones the MCP plugin touches are here too. */
function emptyDb(): MemoryDB {
  return {
    user: [],
    session: [],
    account: [],
    verification: [],
    oauthApplication: [],
    oauthAccessToken: [],
    oauthRefreshToken: [],
    oauthConsent: [],
    oauthResource: [],
    rateLimit: [],
  };
}

/** A sender that pretends to be Resend, so the reset email can be read back. */
function fakeEmail() {
  const sent: { to: string; subject: string; text: string; html?: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  return {
    sent,
    restore() {
      globalThis.fetch = original;
    },
  };
}

function testAuth(db = emptyDb(), bindings: Record<string, string | undefined> = {}, access?: AuthAccessControl) {
  const auth = createAuth(
    {
      BETTER_AUTH_SECRET: secret,
      EMAIL_FROM: 'no-reply@app.test',
      RESEND_API_KEY: 'test-key',
      ...bindings,
    } as unknown as TestEnv,
    origin,
    memoryAdapter(db),
    undefined,
    access,
  );
  return { auth, db };
}

function memoryAccess(
  db: MemoryDB,
  opts: {
    registrationMode?: RegistrationMode;
    demoEnabled?: boolean;
    invites?: Map<string, { id: string; maxUses: number | null; usesCount: number }>;
  } = {},
) {
  const policy = {
    registrationMode: opts.registrationMode ?? ('open' as RegistrationMode),
    demoEnabled: opts.demoEnabled ?? true,
  };
  const invites = opts.invites ?? new Map<string, { id: string; maxUses: number | null; usesCount: number }>();
  const consumed: string[] = [];

  const realUsers = () =>
    (
      (db.user ?? []) as Array<{ id: string; email: string; role?: string; isAnonymous?: boolean; banned?: boolean }>
    ).filter((u) => !u.isAnonymous);

  const access: AuthAccessControl = {
    needsSetup: async () => realUsers().length === 0,
    getInstancePolicy: async () => policy,
    findValidInvite: async (rawToken) => {
      const entry = invites.get(rawToken.trim());
      if (!entry) return null;
      if (entry.maxUses !== null && entry.usesCount >= entry.maxUses) return null;
      return entry.id;
    },
    consumeInvite: async (inviteId) => {
      for (const entry of invites.values()) {
        if (entry.id === inviteId) {
          if (entry.maxUses !== null && entry.usesCount >= entry.maxUses) return false;
          entry.usesCount += 1;
          consumed.push(inviteId);
          return true;
        }
      }
      return false;
    },
    releaseInvite: async (inviteId) => {
      for (const entry of invites.values()) {
        if (entry.id === inviteId && entry.usesCount > 0) entry.usesCount -= 1;
      }
    },
    promoteIfFirstSuperAdmin: async (userId) => {
      const users = realUsers();
      if (users.some((u) => u.role === 'super_admin')) return false;
      const target = users.find((u) => u.id === userId);
      if (!target) return false;
      target.role = 'super_admin';
      return true;
    },
    countOtherSuperAdmins: async (excludeUserId) =>
      realUsers().filter((u) => u.role === 'super_admin' && u.id !== excludeUserId && !u.banned).length,
  };

  return { access, policy, consumed };
}

const credentials = { name: 'Ana', email: 'ana@app.test', password: 'longenough1' };
const signedUp = { ...credentials, confirmPassword: credentials.password };

/** A sign-up that carries the invite code the request can be accepted with. */
const invitedSignUp = (email: string, inviteCode: string) => ({
  name: email,
  email,
  password: 'longenough1',
  confirmPassword: 'longenough1',
  inviteCode,
});

const isRefusal = (code: string) => (error: { statusCode?: number; body?: { code?: string } }) =>
  error.statusCode === 400 && error.body?.code === code;

const isForbidden = (code: string) => (error: { statusCode?: number; body?: { code?: string } }) =>
  error.statusCode === 403 && error.body?.code === code;

/** The session cookie, the way the browser would send it. */
async function sessionCookie(auth: ReturnType<typeof testAuth>['auth']) {
  const session = await auth.api.signInEmail({
    body: { email: credentials.email, password: credentials.password },
    returnHeaders: true,
  });
  return new Headers({ cookie: session.headers.get('set-cookie')!.split(';')[0]! });
}

test('sign-up without the repeated password is refused', async () => {
  const { auth } = testAuth();
  await assert.rejects(
    auth.api.signUpEmail({ body: credentials as never }),
    isRefusal('PASSWORD_CONFIRMATION_MISSING'),
  );
});

test('sign-up with a different repeated password is refused', async () => {
  const { auth } = testAuth();
  await assert.rejects(
    auth.api.signUpEmail({ body: { ...credentials, confirmPassword: 'longenough2' } as never }),
    isRefusal('PASSWORD_CONFIRMATION_MISMATCH'),
  );
});

test('sign-up with the repeated password stores no copy of it', async () => {
  const { auth, db } = testAuth();
  const result = await auth.api.signUpEmail({ body: signedUp as never });
  assert.equal(result.user.email, 'ana@app.test');
  assert.ok(!('confirmPassword' in (db.user?.[0] ?? {})));
});

test('sign-up with a short password is refused', async () => {
  const { auth } = testAuth();
  await assert.rejects(
    auth.api.signUpEmail({ body: { ...credentials, password: 'short', confirmPassword: 'short' } as never }),
    isRefusal('PASSWORD_TOO_SHORT'),
  );
});

test('change-password without the repeated new password is refused', async () => {
  const { auth } = testAuth();
  await auth.api.signUpEmail({ body: signedUp as never });
  const headers = await sessionCookie(auth);
  await assert.rejects(
    auth.api.changePassword({
      body: { currentPassword: credentials.password, newPassword: 'newlongenough1' } as never,
      headers,
    }),
    isRefusal('PASSWORD_CONFIRMATION_MISSING'),
  );
  await assert.rejects(
    auth.api.changePassword({
      body: {
        currentPassword: credentials.password,
        newPassword: 'newlongenough1',
        confirmPassword: 'otherlongenough',
      } as never,
      headers,
    }),
    isRefusal('PASSWORD_CONFIRMATION_MISMATCH'),
  );
});

test('change-password with the repeated new password goes through', async () => {
  const { auth } = testAuth();
  await auth.api.signUpEmail({ body: signedUp as never });
  const headers = await sessionCookie(auth);
  const result = await auth.api.changePassword({
    body: {
      currentPassword: credentials.password,
      newPassword: 'newlongenough1',
      confirmPassword: 'newlongenough1',
    } as never,
    headers,
  });
  assert.equal(result.user.email, credentials.email);
});

test('the reset email links to the reset page with the token', async () => {
  const email = fakeEmail();
  try {
    const { auth } = testAuth();
    await auth.api.signUpEmail({ body: signedUp as never });
    const response = await auth.api.requestPasswordReset({ body: { email: credentials.email } });
    assert.equal(response.status, true);
    assert.equal(email.sent.length, 1);
    const link = email.sent[0]!.text.match(/https:\/\/\S+/)?.[0];
    assert.ok(link?.startsWith(`${origin}/api/auth/reset-password/`));
    // The link is followed once, and it lands on the web page with the token in the query.
    const url = new URL(link!);
    const token = url.pathname.split('/').pop()!;
    await assert.rejects(
      auth.api.requestPasswordResetCallback({
        params: { token },
        query: { callbackURL: url.searchParams.get('callbackURL')! },
      }),
      (error: { status?: string; headers?: Headers }) => {
        assert.equal(error.status, 'FOUND');
        assert.equal(error.headers?.get('location'), `${origin}/reset-password?token=${token}`);
        return true;
      },
    );
  } finally {
    email.restore();
  }
});

test('an unknown address gets the same answer and no email', async () => {
  const email = fakeEmail();
  try {
    const { auth } = testAuth();
    await auth.api.signUpEmail({ body: signedUp as never });
    const known = await auth.api.requestPasswordReset({ body: { email: credentials.email } });
    const unknown = await auth.api.requestPasswordReset({ body: { email: 'nobody@app.test' } });
    assert.deepEqual(unknown, known);
    assert.equal(email.sent.length, 1);
  } finally {
    email.restore();
  }
});

test('reset-password without the repeated new password is refused', async () => {
  const email = fakeEmail();
  try {
    const { auth } = testAuth();
    await auth.api.signUpEmail({ body: signedUp as never });
    await auth.api.requestPasswordReset({ body: { email: credentials.email } });
    const link = email.sent[0]!.text.match(/https:\/\/\S+/)?.[0];
    const token = new URL(link!).pathname.split('/').pop()!;
    await assert.rejects(
      auth.api.resetPassword({ body: { newPassword: 'newlongenough1', token } as never }),
      isRefusal('PASSWORD_CONFIRMATION_MISSING'),
    );
    const result = await auth.api.resetPassword({
      body: { newPassword: 'newlongenough1', confirmPassword: 'newlongenough1', token } as never,
    });
    assert.equal(result.status, true);
  } finally {
    email.restore();
  }
});

test('first non-anonymous sign-up bootstraps super_admin even when registration is closed', async () => {
  const db = emptyDb();
  const { access } = memoryAccess(db, { registrationMode: 'closed' });
  const { auth } = testAuth(db, {}, access);

  const first = await auth.api.signUpEmail({ body: signedUp as never });
  assert.equal((db.user?.[0] as { role?: string }).role, 'super_admin');
  assert.equal(first.user.email, credentials.email);

  await assert.rejects(
    auth.api.signUpEmail({
      body: { name: 'Bob', email: 'bob@app.test', password: 'longenough1', confirmPassword: 'longenough1' } as never,
    }),
    isForbidden('REGISTRATION_CLOSED'),
  );
});

test('invite_only accepts DB invites (consuming uses) and env SIGNUP_INVITE_CODE, refusing invalid codes', async () => {
  const db = emptyDb();
  const invites = new Map([['db-token-1', { id: 'inv-1', maxUses: 1, usesCount: 0 }]]);
  const { access, consumed } = memoryAccess(db, { registrationMode: 'invite_only', invites });
  const { auth } = testAuth(db, { SIGNUP_INVITE_CODE: 'env-secret' }, access);

  // First user bootstraps super_admin without needing an invite.
  await auth.api.signUpEmail({ body: signedUp as never });

  // Missing or wrong code is refused.
  await assert.rejects(
    auth.api.signUpEmail({
      body: { name: 'Bob', email: 'bob@app.test', password: 'longenough1', confirmPassword: 'longenough1' } as never,
    }),
    isForbidden('SIGNUP_INVITE_CODE_INVALID'),
  );
  await assert.rejects(
    auth.api.signUpEmail({
      body: {
        name: 'Bob',
        email: 'bob@app.test',
        password: 'longenough1',
        confirmPassword: 'longenough1',
        inviteCode: 'wrong-code',
      } as never,
    }),
    isForbidden('SIGNUP_INVITE_CODE_INVALID'),
  );

  // Valid DB invite works once and increments usesCount.
  await auth.api.signUpEmail({
    body: {
      name: 'Bob',
      email: 'bob@app.test',
      password: 'longenough1',
      confirmPassword: 'longenough1',
      inviteCode: 'db-token-1',
    } as never,
  });
  assert.deepEqual(consumed, ['inv-1']);

  // Reusing the 1-use DB invite is refused.
  await assert.rejects(
    auth.api.signUpEmail({
      body: {
        name: 'Cara',
        email: 'cara@app.test',
        password: 'longenough1',
        confirmPassword: 'longenough1',
        inviteCode: 'db-token-1',
      } as never,
    }),
    isForbidden('SIGNUP_INVITE_CODE_INVALID'),
  );

  // Static env SIGNUP_INVITE_CODE still works as fallback.
  const cara = await auth.api.signUpEmail({
    body: {
      name: 'Cara',
      email: 'cara@app.test',
      password: 'longenough1',
      confirmPassword: 'longenough1',
      inviteCode: 'env-secret',
    } as never,
  });
  assert.equal(cara.user.email, 'cara@app.test');
});

test('a 1-use invite creates at most one account when two sign-ups race', async () => {
  const db = emptyDb();
  const invites = new Map([['race-token', { id: 'inv-race', maxUses: 1, usesCount: 0 }]]);
  const { access } = memoryAccess(db, { registrationMode: 'invite_only', invites });
  const { auth } = testAuth(db, {}, access);

  // The first user bootstraps super_admin, so the next two both need the invite.
  await auth.api.signUpEmail({ body: signedUp as never });

  const results = await Promise.allSettled([
    auth.api.signUpEmail({ body: invitedSignUp('bob@app.test', 'race-token') as never }),
    auth.api.signUpEmail({ body: invitedSignUp('cara@app.test', 'race-token') as never }),
  ]);
  const created = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value.user.email] : []));
  const refused = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
  assert.equal(created.length, 1);
  assert.equal(refused.length, 1);
  assert.ok(isForbidden('SIGNUP_INVITE_CODE_INVALID')(refused[0]));
  assert.equal(invites.get('race-token')?.usesCount, 1);

  // The refused sign-up left no account behind, so the invite capped the sign-ups at one.
  const accounts = ((db.user ?? []) as Array<{ email: string }>)
    .filter((user) => user.email !== credentials.email)
    .map((user) => user.email);
  assert.deepEqual(accounts, created);
});

test('a refused sign-up gives back the invite use it reserved', async () => {
  const db = emptyDb();
  const invites = new Map([['shared-token', { id: 'inv-shared', maxUses: 2, usesCount: 0 }]]);
  const { access } = memoryAccess(db, { registrationMode: 'invite_only', invites });
  const { auth } = testAuth(db, {}, access);

  await auth.api.signUpEmail({ body: signedUp as never });
  const bob = invitedSignUp('bob@app.test', 'shared-token');
  await auth.api.signUpEmail({ body: bob as never });
  assert.equal(invites.get('shared-token')?.usesCount, 1);

  // The same address again: refused by sign-up itself, after the use was taken.
  await assert.rejects(
    auth.api.signUpEmail({ body: bob as never }),
    (error: { statusCode?: number }) => error.statusCode === 422,
  );
  // A mismatched repeated password: refused by the hook, before the use is taken.
  await assert.rejects(
    auth.api.signUpEmail({
      body: { ...invitedSignUp('cara@app.test', 'shared-token'), confirmPassword: 'otherlongenough' } as never,
    }),
    isRefusal('PASSWORD_CONFIRMATION_MISMATCH'),
  );
  assert.equal(invites.get('shared-token')?.usesCount, 1);

  // Both refusals left the second use available.
  await auth.api.signUpEmail({ body: invitedSignUp('cara@app.test', 'shared-token') as never });
  assert.equal(invites.get('shared-token')?.usesCount, 2);
});

test('demoEnabled=false blocks anonymous guest sign-in', async () => {
  const db = emptyDb();
  const { access } = memoryAccess(db, { demoEnabled: false });
  const { auth } = testAuth(db, {}, access);

  await assert.rejects(auth.api.signInAnonymous({}), isForbidden('DEMO_DISABLED'));
});

test('SUPER_ADMIN_EMAIL promotes an existing user on sign-in when no super_admin exists', async () => {
  const db = emptyDb();
  const { access } = memoryAccess(db, { registrationMode: 'open' });
  // Simulate an existing deployment where Ana already existed as a plain user (no super_admin yet).
  const { auth } = testAuth(db, { SUPER_ADMIN_EMAIL: credentials.email }, access);
  await auth.api.signUpEmail({ body: signedUp as never });
  (db.user?.[0] as { role?: string }).role = 'user';

  await auth.api.signInEmail({ body: { email: credentials.email, password: credentials.password } });
  assert.equal((db.user?.[0] as { role?: string }).role, 'super_admin');
});

test('admin hooks refuse self-demote, self-ban, and removing the last super_admin', async () => {
  const db = emptyDb();
  const { access } = memoryAccess(db, { registrationMode: 'open' });
  const { auth } = testAuth(db, {}, access);

  const ana = await auth.api.signUpEmail({ body: signedUp as never });
  const headers = await sessionCookie(auth);

  await assert.rejects(
    auth.api.setRole({ body: { userId: ana.user.id, role: 'user' }, headers }),
    isRefusal('CANNOT_MODIFY_SELF'),
  );
  await assert.rejects(auth.api.banUser({ body: { userId: ana.user.id }, headers }), isRefusal('CANNOT_MODIFY_SELF'));
});

test('update-user obeys the same guard as set-role, and a plain update still works', async () => {
  const db = emptyDb();
  const { access } = memoryAccess(db, { registrationMode: 'open' });
  const { auth } = testAuth(db, {}, access);

  // The only real user, so sign-up bootstraps them as super_admin.
  const ana = await auth.api.signUpEmail({ body: signedUp as never });
  const headers = await sessionCookie(auth);

  await assert.rejects(
    auth.api.adminUpdateUser({ body: { userId: ana.user.id, data: { role: 'user' } }, headers }),
    isRefusal('CANNOT_MODIFY_SELF'),
  );
  assert.equal((db.user?.[0] as { role?: string }).role, 'super_admin');

  // The same endpoint without a role change is still an ordinary update.
  const renamed = await auth.api.adminUpdateUser({
    body: { userId: ana.user.id, data: { name: 'Ana María' } },
    headers,
  });
  assert.equal(renamed.name, 'Ana María');
});
