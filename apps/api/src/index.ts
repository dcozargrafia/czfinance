import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { AppEnv, AuthServerEnv } from './app-env';
import { createDb, schema, type Db } from './db';
import { accountsRoutes } from './features/accounts/accounts.routes';
import { adminRoutes } from './features/admin/admin.routes';
import { createDbAuthAccess } from './features/admin/auth-access';
import { createAuth } from './features/auth/auth';
import { authConfigRoutes } from './features/auth/auth-config.routes';
import { createSessionAuth } from './features/auth/session-auth';
import { calendarRoutes } from './features/calendar/calendar.routes';
import { balanceAdjustmentsRoutes } from './features/balance-adjustments/balance-adjustments.routes';
import { balancesRoutes } from './features/balances/balances.routes';
import { bankSyncRoutes } from './features/bank-sync/bank-sync.routes';
import { budgetsRoutes } from './features/budgets/budgets.routes';
import { closingRoutes } from './features/closing/closing.routes';
import { categoriesRoutes } from './features/categories/categories.routes';
import { demoRoutes } from './features/demo/demo.routes';
import { guestDataHandoff } from './features/demo/move-guest-data.ts';
import { documentsRoutes } from './features/documents/documents.routes';
import { mcpRoutes } from './features/mcp/mcp.routes';
import { onboardingRoutes } from './features/onboarding/onboarding.routes';
import { dropPushDevices } from './features/push/drop-push-devices';
import { pushRoutes } from './features/push/push.routes';
import { getWaitUntil } from './features/push/send-push';
import { recurringExpensesRoutes } from './features/recurring-expenses/recurring-expenses.routes';
import { recurringTransfersRoutes } from './features/recurring-transfers/recurring-transfers.routes';
import { cardStatementsRoutes } from './features/card-statements/card-statements.routes';
import { expectedIncomesRoutes } from './features/expected-incomes/expected-incomes.routes';
import { settingsRoutes } from './features/settings/settings.routes';
import { spendingRoutes } from './features/spending/spending.routes';
import { transactionsRoutes } from './features/transactions/transactions.routes';
import { transfersRoutes } from './features/transfers/transfers.routes';
import { webhooksRoutes } from './features/webhooks/webhooks.routes';
import { userDataRoutes } from './features/user-data/user-data.routes';
import { onError } from './shared/http';
import { resolveLocale } from './shared/locale';
import { log, safePath } from './shared/log';

// Public routes that need no Better Auth bootstrap; DB is wired only when bound so env-less tests work.
const publicRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    if (c.env?.DB) c.set('db', createDb(c.env.DB));
    await next();
  })
  .route('/api/auth-config', authConfigRoutes);

/** The origin and adapter both Better Auth instances of a request are built with. */
const authBase = (url: string, db: Db) =>
  [new URL(url).origin, drizzleAdapter(db, { provider: 'sqlite', schema })] as const;

// The full instance, only for the routes that sign people in or serve OAuth: it reads
// `oauth_resource` as soon as it is created.
const withAuth = createMiddleware<AuthServerEnv>(async (c, next) => {
  const { db } = c.var;
  c.set(
    'auth',
    createAuth(
      c.env,
      ...authBase(c.req.url, db),
      guestDataHandoff(db),
      createDbAuthAccess(db, c.env),
      getWaitUntil(c),
      (userId) => dropPushDevices(db, userId),
    ),
  );
  await next();
});

// Sign-in, OAuth 2.1 endpoints, JWKS and the RFC 8414 / RFC 9728 discovery documents, plus the MCP server.
const authServerRoutes = new Hono<AuthServerEnv>()
  .on(['GET', 'POST'], ['/api/auth/*', '/.well-known/*'], withAuth, async (c) => {
    const response = await c.var.auth.handler(c.req.raw);
    // Better Auth answers these itself, so `onError` never sees them.
    if (response.status >= 500) {
      log.error('auth.failed_response', {
        requestId: c.var.requestId,
        path: safePath(c.req.path),
        status: response.status,
      });
    }
    return response;
  })
  .use('/mcp', withAuth)
  .route('/mcp', mcpRoutes);

// Routes that require per-request DB, session, and locale context.
const bootstrappedRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    // Per request, never cached per isolate: Better Auth starts D1 I/O on init, and Workers
    // hang when a request awaits I/O that belongs to another request.
    const db = createDb(c.env.DB);
    c.set('db', db);
    c.set('sessionAuth', createSessionAuth(c.env, ...authBase(c.req.url, db)));
    c.set('locale', resolveLocale(c.req.header('accept-language')));
    c.set('requestId', c.req.header('cf-ray') ?? crypto.randomUUID());
    await next();
  })
  // Before the full instance's wildcard: the shell asks for the session on every navigation.
  .on(['GET', 'POST'], '/api/auth/get-session', (c) => c.var.sessionAuth.handler(c.req.raw))
  .route('/', authServerRoutes)
  .route('/api/admin', adminRoutes)
  .route('/api/settings', settingsRoutes)
  .route('/api/onboarding', onboardingRoutes)
  .route('/api/accounts', accountsRoutes)
  .route('/api/closing', closingRoutes)
  .route('/api/balances', balancesRoutes)
  .route('/api/bank-sync', bankSyncRoutes)
  .route('/api/categories', categoriesRoutes)
  .route('/api/transactions', transactionsRoutes)
  .route('/api/transfers', transfersRoutes)
  .route('/api/documents', documentsRoutes)
  .route('/api/balance-adjustments', balanceAdjustmentsRoutes)
  .route('/api/recurring-expenses', recurringExpensesRoutes)
  .route('/api/recurring-transfers', recurringTransfersRoutes)
  .route('/api/calendar', calendarRoutes)
  .route('/api/card-statements', cardStatementsRoutes)
  .route('/api/incomes', expectedIncomesRoutes)
  .route('/api/spending', spendingRoutes)
  .route('/api/webhooks', webhooksRoutes)
  .route('/api/budgets', budgetsRoutes)
  .route('/api/push-subscriptions', pushRoutes)
  .route('/api/demo', demoRoutes)
  .route('/api/user-data', userDataRoutes);

const app = new Hono<AppEnv>().route('/', publicRoutes).route('/', bootstrappedRoutes).onError(onError);

export { createDb } from './db';
export { runScheduled } from './features/scheduled/run-scheduled';
export { pushConfigFrom } from './features/push/push-config';

export type AppType = typeof app;

export default app;
