import { Hono, type Context } from 'hono';
import { setCookie } from 'hono/cookie';
import type { AppEnv } from '../../app-env.ts';
import { jsonBody } from '../../shared/http';
import { requireSession } from '../auth/require-session.ts';
import { deleteAccount, deleteAccountInput } from './delete-account.ts';
import { exportMovementsCsv } from './export-movements-csv.ts';
import { exportUserData } from './export-user-data.ts';

/** The date in a download's filename: UTC, so the name matches the export's own `exportedAt`. */
const dateStamp = (now: Date) => now.toISOString().slice(0, 10);

const attachment = (name: string) => `attachment; filename="${name}"`;

type AuthContext = Awaited<AppEnv['Variables']['auth']['$context']>;

/** Expires the cookies Better Auth sets for a session, the way sign-out does. */
function expireSessionCookies(c: Context<AppEnv>, authCookies: AuthContext['authCookies']) {
  for (const cookie of [authCookies.sessionToken, authCookies.sessionData, authCookies.dontRememberToken]) {
    setCookie(c, cookie.name, '', {
      path: typeof cookie.attributes.path === 'string' ? cookie.attributes.path : '/',
      ...(typeof cookie.attributes.domain === 'string' ? { domain: cookie.attributes.domain } : {}),
      httpOnly: cookie.attributes.httpOnly === true,
      secure: cookie.attributes.secure === true,
      sameSite: 'Lax',
      maxAge: 0,
    });
  }
}

export const userDataRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get('/export', async (c) => {
    const now = new Date();
    const data = await exportUserData(c.var.db, c.var.userId, now);
    return c.body(JSON.stringify(data), 200, {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': attachment(`czfinance-export-${dateStamp(now)}.json`),
    });
  })
  .get('/export/movements.csv', async (c) => {
    const csv = await exportMovementsCsv(c.var.db, c.var.userId, c.var.locale);
    return c.body(csv, 200, {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': attachment(`czfinance-movements-${dateStamp(new Date())}.csv`),
    });
  })
  .post('/delete', jsonBody(deleteAccountInput), async (c) => {
    const authContext = await c.var.auth.$context;
    await deleteAccount(c.var.db, c.var.userId, c.req.valid('json'), {
      verifyPassword: authContext.password.verify,
      documents: c.env.DOCUMENTS,
      bankSecret: c.env.BANK_CREDENTIALS_KEY,
    });
    expireSessionCookies(c, authContext.authCookies);
    return c.json({ deleted: true });
  });
